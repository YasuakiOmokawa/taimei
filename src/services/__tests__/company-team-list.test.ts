import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { teams } from "@/db/drizzle/schema";
import { TeamId } from "@/db/ids";
import { CompanyTeamListDurableObject } from "../../company-team-list-durable-object";
import { writeInCompanyScope } from "../company-scope";
import { CompanyTeamList, writeTeamList } from "../company-team-list";
import { Db } from "../db-service";
import {
  type TeamListSnapshot,
  TeamListStore,
  type TeamListStub,
} from "../team-list-store";
import { fixtureCompanyId, seedTeam } from "./db/seed";
import {
  dbInRollback,
  functionValue,
  ownerDb,
  type TestDb,
  withRollbackDb,
} from "./db/test-db";
import { captureReports } from "./request";
import { sqliteStorage } from "./sqlite-storage";

const COMPANY = fixtureCompanyId("team_list");

const snapshotOf = (version: number, name = "開発"): TeamListSnapshot => ({
  version,
  teams: [
    {
      id: TeamId.make("22222222-2222-4222-8222-222222222222"),
      name,
      assignedUserIds: ["u_2", "u_1"],
    },
    {
      id: TeamId.make("11111111-1111-4111-8111-111111111111"),
      name: "設計",
      assignedUserIds: [],
    },
  ],
});

const useClock = () => {
  vi.useFakeTimers({ now: 1_000_000_000_000, toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
};

const durableObject = (storage = sqliteStorage()) =>
  new CompanyTeamListDurableObject({ storage: { sql: storage } }, {});

const namedBy = (list: TeamListSnapshot | undefined) =>
  list && `${list.version} ${list.teams[0]?.name}`;

it.each([
  [4, "w1", "w1:4 届いた", "w1:5 置いた", "w1:4 届いた"],
  [4, "w2", "w2:4 届いた", "w1:5 置いた", "w2:4 届いた"],
  [5, "w1", "w1:5 届いた", "w1:5 置いた", "w1:5 届いた"],
  [5, "w2", "w2:5 届いた", "w2:5 届いた", "w2:5 届いた"],
  [6, "w1", "w1:6 届いた", "w1:6 届いた", "w1:6 届いた"],
])(
  "版 %i を Worker %s が置くと、DO が空・w1 の版 5 が寿命内・寿命切れの順に %s / %s / %s になる",
  (version, worker, ...expected) => {
    useClock();
    const outcomes = [undefined, 3_599_999, 3_600_000].map((age) => {
      const list = durableObject();
      if (age !== undefined) {
        list.replace("w1", snapshotOf(5, "置いた"));
        vi.advanceTimersByTime(age);
      }
      list.replace(worker, snapshotOf(version, "届いた"));
      return ["w1", "w2"]
        .flatMap((reader) => {
          const read = namedBy(list.read(reader));
          return read ? [`${reader}:${read}`] : [];
        })
        .join(" ");
    });

    expect(outcomes).toEqual(expected);
  },
);

it("DO の一覧は、置いた Worker だけが同じ並びで 3,599,999 ms まで読め、hibernate の後も残り、消すと読めない", () => {
  useClock();
  const storage = sqliteStorage();
  const list = durableObject(storage);
  list.replace("w1", snapshotOf(5));
  vi.advanceTimersByTime(3_599_999);

  expect([list.read("w2"), durableObject(storage).read("w1")]).toEqual([
    undefined,
    snapshotOf(5),
  ]);
  vi.advanceTimersByTime(1);
  expect(list.read("w1")).toBeUndefined();
  list.replace("w1", snapshotOf(6));
  list.clear();
  expect(list.read("w1")).toBeUndefined();
});

it.each([
  ["JSON でない値", "壊れた値"],
  ["項目の足りない、前の形の一覧", '[{"id":"x","name":"開発"}]'],
])(
  "置いてある一覧が%sで読めない時は、消して何も返さず、次は同じ版でも置ける",
  (_, teams) => {
    const storage = sqliteStorage();
    const list = durableObject(storage);
    list.replace("w1", snapshotOf(5));
    storage.exec("UPDATE team_list_snapshot SET teams = ?", teams);

    expect(list.read("w1")).toBeUndefined();
    list.replace("w1", snapshotOf(5, "置き直した"));

    expect(list.read("w1")).toEqual(snapshotOf(5, "置き直した"));
  },
);

it("チームごとの行で一覧を持っていた DO は、起きた時に古い表を名前と user id ごと消し、新しい一覧を置ける", () => {
  const storage = sqliteStorage();
  storage.exec("CREATE TABLE team_list (name TEXT, assigned_user_ids TEXT)");
  storage.exec("INSERT INTO team_list VALUES ('開発', '[\"u_1\"]')");
  storage.exec("CREATE TABLE team_list_meta (version INTEGER)");

  const list = durableObject(storage);
  list.replace("w1", snapshotOf(5));

  expect(list.read("w1")).toEqual(snapshotOf(5));
  expect(
    storage.exec("SELECT name FROM sqlite_master ORDER BY name").toArray(),
  ).toEqual([{ name: "team_list_snapshot" }]);
});

type Script = {
  read?: "置いてある" | "届かない" | "返らない";
  replace?: "返らない";
  replaceFailures?: number;
  clearFailures?: number;
};

const scriptedList = ({
  read,
  replace,
  replaceFailures = 0,
  clearFailures = 0,
}: Script = {}) => {
  const calls: string[] = [];
  const failing = { replace: replaceFailures, clear: clearFailures };
  const call = (name: "replace" | "clear", written: string) => {
    calls.push(written);
    if (failing[name]-- > 0) {
      throw new Error("DO に届かない");
    }
  };
  const stub: TeamListStub = {
    read: () => {
      calls.push("read");
      if (read === "届かない") {
        throw new Error("DO に届かない");
      }
      if (read === "返らない") {
        return new Promise<never>(() => {});
      }
      return read && snapshotOf(5);
    },
    replace: (worker, { version, teams }) => {
      const names = teams.map((team) => team.name).join(",");
      call("replace", `replace:${worker}:${version}:${names}`);
      return replace && new Promise<never>(() => {});
    },
    clear: () => call("clear", "clear"),
  };
  return {
    calls,
    list: CompanyTeamList.from({ getByName: () => stub }, COMPANY, "w1"),
  };
};

const loads = {
  版6: Effect.succeed<unknown>(snapshotOf(6)),
  形違い: Effect.succeed<unknown>({ version: Number.NaN, teams: [] }),
  失敗: Effect.fail("DB に届かない"),
};

const REPLACED = "replace:w1:6:開発,設計";

it.each<[Script, keyof typeof loads, string, number]>([
  [{ read: "置いてある" }, "版6", "5 | read", 0],
  [{}, "版6", `6 | read load ${REPLACED}`, 0],
  [{ read: "届かない" }, "版6", "6 | read load", 1],
  [{ read: "返らない" }, "版6", "6 | read load", 1],
  [{}, "形違い", "SchemaError | read load", 0],
  [{ read: "届かない" }, "形違い", "SchemaError | read load", 1],
  [{}, "失敗", "DB に届かない | read load", 0],
  [{ replaceFailures: 1 }, "版6", `6 | read load ${REPLACED} ${REPLACED}`, 0],
  [{ replaceFailures: 2 }, "版6", `6 | read load ${REPLACED} ${REPLACED}`, 1],
])(
  "snapshotOr は、DO が %o で DB の読みが%sの時、%s と呼び、%i 回報告する",
  async (script, load, expected, reported) => {
    const reports = captureReports();
    const { calls, list } = scriptedList(script);

    const outcome = await Effect.runPromise(
      list
        .snapshotOr(
          Effect.suspend(() => {
            calls.push("load");
            return loads[load];
          }),
        )
        .pipe(
          Effect.map(({ version }) => String(version)),
          Effect.catch((failure) =>
            Effect.succeed(
              typeof failure === "string" ? failure : failure._tag,
            ),
          ),
        ),
    );

    expect(`${outcome} | ${calls.join(" ")}`).toBe(expected);
    expect(reports).toHaveBeenCalledTimes(reported);
  },
);

it("書き直す値の形が違うと、DO に置かずに消して、1 回報告する", async () => {
  const reports = captureReports();
  const { calls, list } = scriptedList();

  await Effect.runPromise(list.rewrite({ version: Number.NaN }));

  expect(calls).toEqual(["clear"]);
  expect(reports).toHaveBeenCalledOnce();
});

const insert = (name: string) =>
  Db.use((db) => Effect.promise(() => db.insert(teams, [{ name }]))).pipe(
    Effect.as(name),
  );

type Write = Effect.Effect<string, string, Db>;

const renameBump = (tx: TestDb) =>
  tx.execute(
    sql`alter function bump_company_team_list(varchar) rename to gone`,
  );
const loseCommit = async () => {
  vi.spyOn(dbInRollback, "transaction").mockRejectedValueOnce(
    new Error("connection terminated"),
  );
};
const failingAfterWrite = (end: Write) => Effect.andThen(insert("戻る"), end);

const outcomeOf = (
  written: Effect.Effect<string, string | { readonly _tag: string }>,
) =>
  Effect.runPromise(
    written.pipe(
      Effect.catch((failure) =>
        Effect.succeed(typeof failure === "string" ? failure : failure._tag),
      ),
      Effect.catchDefect((defect) =>
        Effect.succeed(`投げる ${(defect as Error).message}`),
      ),
    ),
  );

type WriteScene = {
  readonly write?: Write;
  readonly arrange?: (tx: TestDb) => Promise<unknown>;
  readonly script?: Script;
};

const REWRITTEN = "replace:w1:1:書いた";

it.each<[string, WriteScene, string, number]>([
  ["書いて成功する", {}, `書いた | 書いた | ${REWRITTEN}`, 0],
  [
    "書いた後に失敗を返す",
    { write: failingAfterWrite(Effect.fail("rejected")) },
    "rejected |  | ",
    0,
  ],
  [
    "書いた後に投げる",
    { write: failingAfterWrite(Effect.die(new Error("bug"))) },
    "投げる bug |  | ",
    0,
  ],
  [
    "commit したか分からない",
    { arrange: loseCommit },
    "DbUnavailable |  | clear",
    0,
  ],
  [
    "版を増やす文を DB が拒む",
    { arrange: renameBump },
    "UnexpectedDbAnswer |  | ",
    0,
  ],
  [
    "書いて成功し、DO の書き直しが返らない",
    { script: { replace: "返らない" } },
    `書いた | 書いた | ${REWRITTEN} clear`,
    1,
  ],
  [
    "書いて成功し、DO の書き直しが 1 回届かない",
    { script: { replaceFailures: 1 } },
    `書いた | 書いた | ${REWRITTEN} ${REWRITTEN}`,
    0,
  ],
  [
    "書いて成功し、DO の書き直しも消すのも 2 回とも届かない",
    { script: { replaceFailures: 2, clearFailures: 2 } },
    `書いた | 書いた | ${REWRITTEN} ${REWRITTEN} clear clear`,
    2,
  ],
])(
  "writeTeamList は、%sと、%o から「結果 | 残る行 | 返す前の DO への呼び出し」を %s にし、%i 回報告する",
  (_, { write = insert("書いた"), arrange, script }, expected, reported) =>
    withRollbackDb(async (tx) => {
      const reports = captureReports();
      const { calls, list } = scriptedList(script);
      await arrange?.(tx);

      const outcome = await outcomeOf(writeTeamList(dbInRollback, list, write));
      const calledBeforeReturn = calls.join(" ");
      vi.restoreAllMocks();

      const rows = await tx
        .select({ name: teams.name })
        .from(teams)
        .where(eq(teams.companyId, COMPANY));
      expect(
        `${outcome} | ${rows.map((row) => row.name)} | ${calledBeforeReturn}`,
      ).toBe(expected);
      expect(reports).toHaveBeenCalledTimes(reported);
    }),
);

it("版を上げずに teams を書いた本物の commit は DB が拒み、UnexpectedDbAnswer を返して行を残さない", async () => {
  try {
    expect(
      await outcomeOf(
        writeInCompanyScope(ownerDb, COMPANY, insert("残らない")),
      ),
    ).toBe("UnexpectedDbAnswer");
    expect(
      await ownerDb.select().from(teams).where(eq(teams.companyId, COMPANY)),
    ).toEqual([]);
  } finally {
    await ownerDb.delete(teams).where(eq(teams.companyId, COMPANY));
  }
});

it("外れの読み取りが DB を読んだ後に書き込みが新しい版を置くと、遅れて届いた古い版の一覧は置かない", () =>
  withRollbackDb(async (tx) => {
    await seedTeam(tx, COMPANY, "前から");
    const store = new TeamListStore(sqliteStorage());
    const reached = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    let placing = 0;
    const stub: TeamListStub = {
      read: (worker) => store.read(worker),
      replace: async (worker, snapshot) => {
        if (++placing === 1) {
          reached.resolve();
          await released.promise;
        }
        store.replace(worker, snapshot);
      },
      clear: () => store.clear(),
    };
    const list = CompanyTeamList.from({ getByName: () => stub }, COMPANY, "w1");

    const staleRead = Effect.runPromise(
      list.snapshotOr(
        Effect.promise(() =>
          functionValue(dbInRollback, sql`company_team_list(${COMPANY})`),
        ),
      ),
    );
    await reached.promise;
    await outcomeOf(writeTeamList(dbInRollback, list, insert("新しい")));
    released.resolve();
    await staleRead;

    expect(
      store
        .read("w1")
        ?.teams.map((team) => team.name)
        .sort(),
    ).toEqual(["前から", "新しい"]);
  }));
