import { eq } from "drizzle-orm";
import { Effect, Result } from "effect";
import { expect, expectTypeOf, it, vi } from "vitest";
import { TEAMS_NAME_UNIQUE, teams } from "@/db/drizzle/schema";
import type { CompanyRows, UnscopedDb } from "@/db/scoped";
import type { purgeDeparted } from "@/src/lib/purge-departed";
import { runPointsOn } from "@/src/services";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import {
  dbInRollback,
  withRollbackDb,
} from "@/src/services/__tests__/db/test-db";
import { emptyTeamListOf, sessionIn } from "@/src/services/__tests__/request";
import { writeInCompanyScope } from "@/src/services/company-scope";
import { CompanyTeamList } from "@/src/services/company-team-list";
import { Db } from "@/src/services/db-service";
import { teamManagement } from "@/src/services/team-management";
import { runQuery } from "@/src/services/team-queries";
import { DuplicateName, NotManager } from "@/src/spa-contract";
import type { DecodedHandlers } from "@/src/spa-http-api";
import type { RequestEnv } from "../app";

const companyId = fixtureCompanyId("guards");
const run = runPointsOn(
  dbInRollback,
  emptyTeamListOf,
)(sessionIn(companyId, "MEMBER"));
const nothing = () => Effect.void;

it("実行口の本体は、渡された操作のほかの Service を要求できない (型検査で見る)", () => {
  const requests = () => [
    // @ts-expect-error 読み取りの実行口は transaction を開かない
    run.reads(() => Db.use(nothing)),
    // @ts-expect-error 管理の操作は、管理者を判定する teamManagement で走らせる
    run.myLevels(() => teamManagement),
    // @ts-expect-error DO の一覧は、commit の後に writeTeamList が書き直す
    run.teamManagement(() => CompanyTeamList.use(nothing)),
  ];
  expect(requests).toBeTypeOf("function");
});

it("handler は、契約に無い失敗・生の request・契約と違う応答・書き漏らしを型エラーにする (型検査で見る)", () => {
  const list = (handler: DecodedHandlers["members"]["list"]) => handler;
  const handlers = () => [
    // @ts-expect-error members.list は NotDeclared を宣言していない
    list(() => Effect.fail("NotDeclared")),
    // @ts-expect-error handler は decode した params・payload だけを受ける
    list(({ request }) => Effect.as(Effect.log(request), { members: [] })),
    // @ts-expect-error 応答は契約の形だけを返せる
    list(() => Effect.succeed({ rows: [] })),
    // @ts-expect-error members の endpoint に list が無い
    {} satisfies DecodedHandlers["members"],
  ];
  expect(handlers).toBeTypeOf("function");
});

it("事業所の scope の外の接続は、scope の中の行を受ける口に渡せず、自分で scope を開く口には渡せる (型検査で見る)", () => {
  expectTypeOf<UnscopedDb>().not.toExtend<Db["Service"]>();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof writeInCompanyScope>[0]
  >();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof purgeDeparted>[0]["db"]
  >();
  const nested = (rows: CompanyRows) =>
    // @ts-expect-error scope の中で別の事業所の scope を開くと、外の transaction の終わりまで残る
    writeInCompanyScope(rows, companyId, Effect.void);
  expect(nested).toBeTypeOf("function");
});

it("要求ごとの env は、事業所に結び付いていない接続を持たない (持つと、どの route からも任意の事業所を読み書きできる。型検査で見る)", () => {
  expectTypeOf<
    Extract<RequestEnv[keyof RequestEnv], Pick<UnscopedDb, "execute">>
  >().toEqualTypeOf<never>();
});

it("事業所の行は、事業所 id を渡す・絞り込みを書き直す・条件なしで変える・素の SQL を流す書き方を型エラーにする (型検査で見る)", () => {
  const named = eq(teams.name, "開発");
  const moved = { name: "新", companyId };
  const misuses = (rows: CompanyRows) => [
    // @ts-expect-error 事業所 id は scope が入れる
    rows.insert(teams, [{ companyId, name: "新" }]),
    // @ts-expect-error 行の事業所は変えられない
    rows.update(teams, { companyId }, named),
    // @ts-expect-error 変数に入れて渡しても、行の事業所は変えられない
    rows.update(teams, moved, named),
    rows.upsert(teams, [{ name: "新" }], {
      target: [teams.id],
      // @ts-expect-error 同じ行が既にある時も、行の事業所は変えられない
      set: { companyId },
    }),
    rows
      .insert(teams, [{ name: "新" }])
      // @ts-expect-error 既にある行を変えられるのは upsert だけ
      .onConflictDoUpdate({ target: teams.id, set: { name: "新" } }),
    // @ts-expect-error 条件を忘れると、事業所の全部の行が変わる
    rows.update(teams, { name: "新" }),
    // @ts-expect-error 条件を忘れると、事業所の全部の行が消える
    rows.delete(teams),
    // @ts-expect-error 絞り込みを書き直すと、他社の行に届く
    rows.update(teams, { name: "新" }, named).where(named),
    // @ts-expect-error 絞り込みを書き直すと、他社の行に届く
    rows.delete(teams, named).where(named),
    // @ts-expect-error 絞り込みを書き直すと、他社の行に届く
    rows.select(teams, { id: teams.id }).where(named),
    // @ts-expect-error つないだ表には、事業所の絞り込みが付かない
    rows.select(teams, { id: teams.id }).leftJoin(teams, named),
    // @ts-expect-error 条件が undefined になると、黙って広く消える
    rows.delete(teams, named, undefined),
    // @ts-expect-error 素の SQL には、事業所の絞り込みが付かない
    rows.execute("delete from teams"),
    // @ts-expect-error 関数が読み書きする事業所は scope が決める
    rows.bumpTeamList(companyId),
  ];
  expect(misuses).toBeTypeOf("function");
});

it("書き込みの失敗に写せるのは、DB の制約の名前だけである (型検査で見る)", () => {
  const write = (rows: CompanyRows) =>
    runQuery(() => rows.insert(teams, [{ name: "新" }]), {
      [TEAMS_NAME_UNIQUE]: () => new DuplicateName(),
      // @ts-expect-error 制約の名前でない
      teams_company_id_unique: () => new DuplicateName(),
    });
  expect(write).toBeTypeOf("function");
});

it("管理の実行口は、HTTP の middleware を通らなくてもメンバーを NotManager にし、本体を実行しない", () =>
  withRollbackDb(async () => {
    const body = vi.fn();

    const result = await Effect.runPromise(
      Effect.result(run.teamManagement(() => Effect.sync(body))),
    );

    expect(result).toEqual(Result.fail(new NotManager()));
    expect(body).not.toHaveBeenCalled();
  }));
