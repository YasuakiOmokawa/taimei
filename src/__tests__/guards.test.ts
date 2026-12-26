import { Effect, Result } from "effect";
import { expect, expectTypeOf, it, vi } from "vitest";
import { TEAMS_NAME_UNIQUE } from "@/db/drizzle/schema";
import type { CompanyScopedDb, UnscopedDb } from "@/db/scoped";
import type { purgeDeparted } from "@/src/lib/purge-departed";
import {
  runTeamManagement,
  runTeamReads,
  runTeamService,
} from "@/src/services";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { withRollbackDb } from "@/src/services/__tests__/db/test-db";
import { emptyTeamListStore } from "@/src/services/__tests__/request";
import { writeInCompanyScope } from "@/src/services/company-scope";
import { CompanyTeamList } from "@/src/services/company-team-list";
import { Db, type ReadDb } from "@/src/services/db-service";
import type { RequestSession } from "@/src/services/request-session";
import { teamManagement } from "@/src/services/team-management";
import { runWrite } from "@/src/services/team-queries";
import { DuplicateName, NotManager } from "@/src/spa-contract";
import type { DecodedHandlers } from "@/src/spa-http-api";

vi.mock("@/db/drizzle/client", async () => ({
  db: (await import("@/src/services/__tests__/db/test-db")).dbInRollback,
}));

const companyId = fixtureCompanyId("guards");
const session: RequestSession = {
  companyId,
  userId: "u_1",
  userName: "山田",
  role: "MEMBER",
  companyMembers: [],
  companyTeamList: CompanyTeamList.from(
    { getByName: emptyTeamListStore },
    companyId,
    "v1",
  ),
};
const nothing = () => Effect.void;

it("実行口の本体は、渡された操作のほかの Service を要求できない (型検査で見る)", () => {
  const requests = () => [
    // @ts-expect-error 読み取りの実行口は transaction を開かない
    runTeamReads(session, () => Db.use(nothing)),
    // @ts-expect-error 管理の操作は、管理者を判定する runTeamManagement で走らせる
    runTeamService(session, () => teamManagement),
    // @ts-expect-error DO の一覧は、commit の後に writeTeamList が書き直す
    runTeamManagement(session, () => CompanyTeamList.use(nothing)),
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

it("事業所の scope の外の接続は、scope の中の接続を受ける口に渡せず、自分で scope を開く口には渡せる (型検査で見る)", () => {
  expectTypeOf<UnscopedDb>().not.toExtend<Db["Service"]>();
  expectTypeOf<UnscopedDb>().toExtend<ReadDb["Service"]>();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof writeInCompanyScope>[0]
  >();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof purgeDeparted>[0]["db"]
  >();
  const nested = (tx: CompanyScopedDb) =>
    // @ts-expect-error scope の中で別の事業所の scope を開くと、外の transaction の終わりまで残る
    writeInCompanyScope(tx, companyId, Effect.void);
  expect(nested).toBeTypeOf("function");
});

it("書き込みの失敗に写せるのは、DB の制約の名前だけである (型検査で見る)", () => {
  const write = (db: CompanyScopedDb) =>
    runWrite(db, async () => [], {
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
      Effect.result(runTeamManagement(session, () => Effect.sync(body))),
    );

    expect(result).toEqual(Result.fail(new NotManager()));
    expect(body).not.toHaveBeenCalled();
  }));
