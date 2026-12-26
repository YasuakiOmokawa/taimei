import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import {
  COMPANIES,
  changesBetween,
  seedWorld,
  withNames,
  worldLinesOf,
} from "@/src/__tests__/world-lines";
import {
  dbInRollback,
  type TestDb,
  withRollbackDb,
} from "@/src/services/__tests__/db/test-db";
import { captureReports } from "@/src/services/__tests__/request";
import {
  CompanyTeamList,
  deleteCompanyTeams,
} from "@/src/services/company-team-list";
import type { TeamListStub } from "@/src/services/team-list-store";
import { MembershipCheck } from "../membership-answer";
import { type PurgeReport, purgeDeparted } from "../purge-departed";

const SEED = `
  A/開発: 設計
  A/開発/u_1: 設計=2
  A/開発/u_2: 設計=1
  B/他社: 設計
  B/他社/u_3: 設計=3
`;

const active = (...memberUserIds: string[]) =>
  MembershipCheck.Active({ memberUserIds });
const deleted = MembershipCheck.Deleted();

type Scene = {
  A: MembershipCheck | "照合が投げる" | "commit が分からない";
  B?: MembershipCheck;
  arrange?: string[];
  startedAt?: Date;
  unreachableList?: "A";
  unclearableListOnRun?: 0;
  runs?: 1 | 2 | 3;
};

const whyOf = (error: Error): string =>
  error.message.split("\n")[0] ||
  `${error.name} (${whyOf(error.cause as Error)})`;

const purge = async (tx: TestDb, scene: Scene) => {
  const ids = new Map<string, string>(Object.entries(COMPANIES));
  await seedWorld(tx, SEED, ids);
  for (const statement of scene.arrange ?? []) {
    await tx.execute(sql.raw(statement));
  }
  const nameOf = new Map([...ids].map(([name, id]) => [id, name]));
  const named = (text: string) => withNames(text, ids, (name) => name);
  const events: string[] = [];
  captureReports().mockImplementation(({ message, cause }: Error) => {
    events.push(named(`報告 ${message} ← ${whyOf(cause as Error)}`));
  });
  let currentRun = 0;
  const getByName = (companyId: string): TeamListStub => {
    const name = nameOf.get(companyId);
    return {
      read: () => undefined,
      replace: (workerVersion, { version, teams }) => {
        const listed = teams
          .map((team) => `${team.name}[${team.assignedUserIds.join(" ")}]`)
          .join(" ");
        events.push(
          `${name} の DO を ${workerVersion} の版 ${version} にする: ${listed}`,
        );
        if (scene.unreachableList === name) {
          throw new Error("DO に届かない");
        }
      },
      clear: () => {
        events.push(`${name} の DO を消す`);
        if (name === "A" && scene.unclearableListOnRun === currentRun) {
          throw new Error("DO に届かない");
        }
      },
    };
  };
  let report: PurgeReport | undefined;
  let lines: string[] = [];
  let before: string[] = [];
  for (let run = 0; run < (scene.runs ?? 1); run++) {
    currentRun = run;
    events.length = 0;
    before = await worldLinesOf(tx, ids);
    report = await purgeDeparted({
      db: dbInRollback,
      startedAt: scene.startedAt ?? new Date("2100-01-01"),
      teamListOf: (companyId) =>
        CompanyTeamList.from({ getByName }, companyId, "w1"),
      checkMemberships: async ({ companyId, userIds }) => {
        const name = nameOf.get(companyId) as "A" | "B";
        events.push(
          `${name} を照合する: ${userIds.toSorted().join(" ")}`.trim(),
        );
        const answer = name === "A" ? scene.A : (scene.B ?? active("u_3"));
        if (answer === "照合が投げる") {
          throw new Error("照合が投げた");
        }
        if (answer === "commit が分からない") {
          vi.spyOn(dbInRollback, "transaction").mockRejectedValueOnce(
            new Error("connection terminated"),
          );
          return deleted;
        }
        return answer;
      },
    });
    lines = await worldLinesOf(tx, ids);
  }
  const namesOf = (companyIds: string[] = []) =>
    companyIds.map(named).sort().join(" ");
  return [
    `削除 [${namesOf(report?.deletedCompanyIds)}] 外した割り当て ${report?.removedAssignments} 飛ばした [${namesOf(report?.skippedCompanyIds)}]`,
    ...events.toSorted((a, b) => companyOf(a).localeCompare(companyOf(b))),
    ...changesBetween(before, lines),
  ].join("\n");
};

const companyOf = (event: string) => /[AB]\b/.exec(event)?.[0] ?? "";

const A_REMOVED = `
- A/開発: 設計
- A/開発/u_1: 設計=2
- A/開発/u_2: 設計=1`;

it.each<[title: string, scene: Scene, outcome: string]>([
  [
    "所属する人が揃っていれば、何も消さず、DO を触らない",
    { A: active("u_1", "u_2") },
    `削除 [] 外した割り当て 0 飛ばした []
A を照合する: u_1 u_2
B を照合する: u_3`,
  ],
  [
    "削除済みの事業所は、チーム・スキル・割り当て・記入がすべて消え、DO の一覧は書き直さずに消す",
    { A: deleted },
    `削除 [A] 外した割り当て 0 飛ばした []
A を照合する: u_1 u_2
A の DO を消す
A の DO を消す
B を照合する: u_3${A_REMOVED}`,
  ],
  [
    "所属しない人の割り当てと記入だけを消し、外した後の一覧を DO に置く",
    { A: active("u_1") },
    `削除 [] 外した割り当て 1 飛ばした []
A を照合する: u_1 u_2
A の DO を w1 の版 1 にする: 開発[u_1]
B を照合する: u_3
- A/開発/u_2: 設計=1`,
  ],
  [
    "照合を始めた後に作った割り当ては、所属の答えに無くても消さない",
    {
      A: active(),
      arrange: [
        "update team_assignments set created_at = '2101-01-01' where user_id = 'u_2'",
      ],
    },
    `削除 [] 外した割り当て 1 飛ばした []
A を照合する: u_1 u_2
A の DO を w1 の版 1 にする: 開発[u_2]
B を照合する: u_3
- A/開発/u_1: 設計=2`,
  ],
  [
    "去った人がいて消した行が 0 でも、版を上げて DO に置き直す",
    { A: active(), startedAt: new Date(0) },
    `削除 [] 外した割り当て 0 飛ばした []
A を照合する: u_1 u_2
A の DO を w1 の版 1 にする: 開発[u_1 u_2]
B を照合する: u_3`,
  ],
  [
    "照合が失敗した事業所は残して 1 回報告し、ほかの事業所は消す",
    {
      A: MembershipCheck.Unknown({ cause: new Error("auth に届かない") }),
      B: deleted,
    },
    `削除 [B] 外した割り当て 0 飛ばした [A]
A を照合する: u_1 u_2
報告 checkMemberships failed: A ← auth に届かない
B を照合する: u_3
B の DO を消す
B の DO を消す
- B/他社: 設計
- B/他社/u_3: 設計=3`,
  ],
  [
    "auth ホストに記録の無い事業所は、消さずに飛ばして 1 回報告する",
    { A: MembershipCheck.NotFound() },
    `削除 [] 外した割り当て 0 飛ばした [A]
A を照合する: u_1 u_2
報告 checkMemberships failed: A ← checkMemberships: NotFound
B を照合する: u_3`,
  ],
  [
    "照合が投げた事業所は飛ばして 1 回報告し、次の事業所を続ける",
    { A: "照合が投げる", B: active() },
    `削除 [] 外した割り当て 1 飛ばした [A]
A を照合する: u_1 u_2
報告 purgeDeparted failed: A ← 照合が投げた
B を照合する: u_3
B の DO を w1 の版 1 にする: 他社[]
- B/他社/u_3: 設計=3`,
  ],
  [
    "commit したか分からない事業所は、DO の一覧を消して飛ばし、次の事業所を続ける",
    { A: "commit が分からない" },
    `削除 [] 外した割り当て 0 飛ばした [A]
A を照合する: u_1 u_2
A の DO を消す
A の DO を消す
報告 purgeDeparted failed: A ← DbUnavailable (connection terminated)
B を照合する: u_3`,
  ],
  [
    "DO に置けなくても、外した割り当てを数えて 1 回報告し、DO の一覧を消す",
    { A: active("u_1"), unreachableList: "A" },
    `削除 [] 外した割り当て 1 飛ばした []
報告 An error occurred in Effect.tryPromise ← DO に届かない
A を照合する: u_1 u_2
A の DO を w1 の版 1 にする: 開発[u_1]
A の DO を w1 の版 1 にする: 開発[u_1]
A の DO を消す
B を照合する: u_3
- A/開発/u_2: 設計=1`,
  ],
  [
    "削除済みの事業所の DO を消せない間は、行も消さずに飛ばす",
    { A: deleted, unclearableListOnRun: 0 },
    `削除 [] 外した割り当て 0 飛ばした [A]
報告 An error occurred in Effect.tryPromise ← DO に届かない
A を照合する: u_1 u_2
A の DO を消す
A の DO を消す
報告 purgeDeparted failed: A ← DO の一覧を消せないので、行を消さずに次の回を待つ
B を照合する: u_3`,
  ],
  [
    "DO を消せなかった削除済みの事業所は、消せるようになった次の回で消す",
    { A: deleted, unclearableListOnRun: 0, runs: 2 },
    `削除 [A] 外した割り当て 0 飛ばした []
A を照合する: u_1 u_2
A の DO を消す
A の DO を消す
B を照合する: u_3${A_REMOVED}`,
  ],
  [
    "削除済みの事業所の行を消した次の回も、その間に遅れた読み取りが置いた古い一覧が残らないように、DO を消す",
    { A: deleted, runs: 2 },
    `削除 [A] 外した割り当て 0 飛ばした []
A を照合する:
A の DO を消す
A の DO を消す
B を照合する: u_3`,
  ],
  [
    "チームを全部消した後で削除された事業所も、DO の一覧を消す",
    {
      A: deleted,
      arrange: [
        `delete from teams where company_id = '${COMPANIES.A}'`,
        `insert into company_team_list_versions (company_id, version) values ('${COMPANIES.A}', 2)`,
      ],
    },
    `削除 [A] 外した割り当て 0 飛ばした []
A を照合する:
A の DO を消す
A の DO を消す
B を照合する: u_3`,
  ],
  [
    "同じ答えで 3 回流すと、3 回目は削除済みの事業所を照合しない",
    { A: deleted, B: active(), runs: 3 },
    `削除 [] 外した割り当て 0 飛ばした []
B を照合する:`,
  ],
  [
    "事業所 id の形に合わない行は、その事業所だけを飛ばして 1 回報告する",
    {
      A: deleted,
      arrange: [
        "insert into teams (company_id, name) values ('not-a-company', '形の違う事業所')",
      ],
    },
    `削除 [A] 外した割り当て 0 飛ばした [not-a-company]
報告 purgeDeparted failed: not-a-company ← Schema validation failed
A を照合する: u_1 u_2
A の DO を消す
A の DO を消す
B を照合する: u_3${A_REMOVED}`,
  ],
])("%s", (_, scene, outcome) =>
  withRollbackDb(async (tx) => {
    expect(await purge(tx, scene)).toBe(outcome);
  }),
);

it.each<[state: string, runs: 1 | 2, arrange: string[]]>([
  ["チームのある", 2, []],
  [
    "チームを全部消した",
    1,
    [`delete from teams where company_id = '${COMPANIES.A}'`],
  ],
])(
  "%s事業所が削除されると、%d 回で、その行は company_id を持つどの表にも残らず、ほかの事業所の版は残る",
  (_, runs, arrange) =>
    withRollbackDb(async (tx) => {
      await purge(tx, {
        A: deleted,
        runs,
        arrange: [
          ...arrange,
          `insert into company_team_list_versions (company_id, version) values ('${COMPANIES.A}', 4), ('${COMPANIES.B}', 5)`,
        ],
      });

      const { rows: tables } = await tx.execute<{ name: string }>(
        sql`select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'company_id' order by 1`,
      );
      const tablesHolding = async (companyId: string) => {
        const holding: string[] = [];
        for (const { name } of tables) {
          const { rows } = await tx.execute(
            sql`select 1 from ${sql.identifier(name)} where company_id = ${companyId}`,
          );
          if (rows.length > 0) {
            holding.push(name);
          }
        }
        return holding;
      };
      expect(await tablesHolding(COMPANIES.A)).toEqual([]);
      expect(await tablesHolding(COMPANIES.B)).toEqual(
        tables.map(({ name }) => name),
      );
    }),
);

it("事業所の行を消す前と、commit した後に、DO の一覧を消す", () =>
  withRollbackDb(async (tx) => {
    await seedWorld(
      tx,
      SEED,
      new Map<string, string>(Object.entries(COMPANIES)),
    );
    const events: string[] = [];
    const stub: TeamListStub = {
      read: () => undefined,
      replace: () => {},
      clear: () => {
        events.push("DO を消す");
      },
    };
    const transaction: typeof dbInRollback.transaction = async (run) => {
      const written = await dbInRollback.transaction(run);
      events.push("commit");
      return written;
    };
    await Effect.runPromise(
      deleteCompanyTeams(
        { transaction, execute: dbInRollback.execute },
        CompanyTeamList.from({ getByName: () => stub }, COMPANIES.A, "w1"),
      ),
    );
    expect(events).toEqual(["DO を消す", "commit", "DO を消す"]);
  }));
