import { eq, sql } from "drizzle-orm";
import { Effect, Result } from "effect";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { teams } from "@/db/drizzle/schema";
import { TeamId } from "@/db/ids";
import { sendErrorReportsTo } from "@/src/lib/report-error";
import { writeInCompanyScope } from "../company-scope";
import { CompanyTeamList, writeTeamList } from "../company-team-list";
import type { Db } from "../db-service";
import { DbUnavailable } from "../failures";
import {
  LIFETIME_MS,
  type TeamListSnapshot,
  TeamListStore,
} from "../team-list-store";
import { fixtureCompanyId } from "./db/seed";
import {
  asAppRole,
  functionValue,
  type TestDb,
  teamListVersion,
  testDb,
  withRollback,
} from "./db/test-db";
import {
  captureReports,
  companyTeamListBackedBy,
  readReplaceClearCounts,
  type TeamListStubSpy,
  teamListStubOf,
} from "./request";
import { sqliteStorage } from "./sqlite-storage";

const snapshotOf = (version: number, name = "開発"): TeamListSnapshot => ({
  version,
  teams: [
    {
      id: TeamId.make("11111111-1111-4111-8111-111111111111"),
      name,
      assignedUserIds: ["u_1", "u_2"],
    },
    {
      id: TeamId.make("22222222-2222-4222-8222-222222222222"),
      name: "設計",
      assignedUserIds: [],
    },
  ],
});

const useFakeClock = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
};

describe("TeamListStore", () => {
  it("空の storage は何も返さない", () => {
    expect(new TeamListStore(sqliteStorage()).read("w1")).toBeUndefined();
  });

  it("置いた一覧を、同じ Worker の version で同じ並びのまま読める", () => {
    const store = new TeamListStore(sqliteStorage());

    store.replace("w1", snapshotOf(5));

    expect(store.read("w1")).toEqual(snapshotOf(5));
  });

  it("置いた時と違う Worker の version では読めない", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));

    expect(store.read("w2")).toBeUndefined();
  });

  it("置いてある版以下の版では置き換えない", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5, "新しい"));

    store.replace("w1", snapshotOf(5, "同じ版"));
    store.replace("w1", snapshotOf(4, "古い"));

    expect(store.read("w1")).toEqual(snapshotOf(5, "新しい"));
  });

  it("置いてある版より大きい版で置き換える", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));

    store.replace("w1", snapshotOf(6, "新しい"));

    expect(store.read("w1")).toEqual(snapshotOf(6, "新しい"));
  });

  it("置いた時と違う Worker の version なら、同じ版で置き換える", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));

    store.replace("w2", snapshotOf(5, "deploy の後"));

    expect(store.read("w2")).toEqual(snapshotOf(5, "deploy の後"));
  });

  it("置いた時と違う Worker の version でも、小さい版では置き換えない", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5, "古い Worker が置いた新しい版"));

    store.replace("w2", snapshotOf(4, "新しい Worker が読んだ古い版"));

    expect(store.read("w1")).toEqual(
      snapshotOf(5, "古い Worker が置いた新しい版"),
    );
  });

  it("置いてから 3,599,999 ms は読め、3,600,000 ms で読めない", () => {
    useFakeClock();
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));

    vi.advanceTimersByTime(LIFETIME_MS - 1);
    expect(store.read("w1")).toEqual(snapshotOf(5));
    vi.advanceTimersByTime(1);
    expect(store.read("w1")).toBeUndefined();
  });

  it("寿命の切れた後は、版が小さくても置き換える", () => {
    useFakeClock();
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));
    vi.advanceTimersByTime(LIFETIME_MS);

    store.replace("w1", snapshotOf(3, "寿命の後"));

    expect(store.read("w1")).toEqual(snapshotOf(3, "寿命の後"));
  });

  it("寿命の切れた後に同じ版・同じ Worker の version で置くと、一覧を書き換えずに寿命だけを延ばす", () => {
    useFakeClock();
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5, "置いた一覧"));
    vi.advanceTimersByTime(LIFETIME_MS);

    store.replace("w1", snapshotOf(5, "同じ版の別の一覧"));

    expect(store.read("w1")).toEqual(snapshotOf(5, "置いた一覧"));
  });

  it("置いてある一覧が壊れて読めない時は、表を消して何も返さず、次は同じ版でも置ける", () => {
    const sql = sqliteStorage();
    const store = new TeamListStore(sql);
    store.replace("w1", snapshotOf(5));
    sql.exec("UPDATE team_list SET assigned_user_ids = ?", "壊れた値");

    expect(store.read("w1")).toBeUndefined();
    store.replace("w1", snapshotOf(5, "置き直した一覧"));

    expect(store.read("w1")).toEqual(snapshotOf(5, "置き直した一覧"));
  });

  it("消した後は読めない", () => {
    const store = new TeamListStore(sqliteStorage());
    store.replace("w1", snapshotOf(5));

    store.clear();

    expect(store.read("w1")).toBeUndefined();
  });

  it("hibernate の後の新しい instance も、寿命の内なら置いた一覧を読める", () => {
    const sql = sqliteStorage();
    new TeamListStore(sql).replace("w1", snapshotOf(5));

    expect(new TeamListStore(sql).read("w1")).toEqual(snapshotOf(5));
  });
});

describe("CompanyTeamList", () => {
  const stub = () => ({
    read: vi.fn((): TeamListSnapshot | undefined => snapshotOf(5)),
    replace: vi.fn(),
    clear: vi.fn(),
  });
  const loading = (value: unknown) => vi.fn(() => value);
  const snapshotOrOf = <E>(
    teamStub: ReturnType<typeof stub>,
    load: Effect.Effect<unknown, E>,
  ) => CompanyTeamList.fromStub(() => teamStub, "w1").snapshotOr(load);
  const snapshotOrLoaded = (
    teamStub: ReturnType<typeof stub>,
    load: () => unknown,
  ) => Effect.runPromise(snapshotOrOf(teamStub, Effect.sync(load)));
  const snapshotOrFailure = <E>(
    teamStub: ReturnType<typeof stub>,
    load: Effect.Effect<unknown, E>,
  ) => Effect.runPromise(Effect.flip(snapshotOrOf(teamStub, load)));

  it("DO に一覧がある時の snapshotOr は、load を流さず、置いてある一覧を返し、置き直さない", async () => {
    const stored = stub();
    const load = loading(snapshotOf(6));

    const snapshot = await snapshotOrLoaded(stored, load);

    expect(snapshot).toEqual(snapshotOf(5));
    expect(load).not.toHaveBeenCalled();
    expect(stored.replace).not.toHaveBeenCalled();
  });

  it("DO が空の時の snapshotOr は、load の値を返し、その値を Worker の version と一緒に DO に置く", async () => {
    const empty = stub();
    empty.read.mockImplementation(() => undefined);
    const load = loading(snapshotOf(6));

    const snapshot = await snapshotOrLoaded(empty, load);

    expect(snapshot).toEqual(snapshotOf(6));
    expect(load).toHaveBeenCalledOnce();
    expect(empty.replace).toHaveBeenCalledExactlyOnceWith("w1", snapshotOf(6));
  });

  it("DO の読み取りが失敗した時の snapshotOr は、load の値を返し、DO に置きに行かず、1 回報告する", async () => {
    const reports = captureReports();
    const failing = stub();
    failing.read.mockImplementation(() => {
      throw new Error("DO に届かない");
    });
    const load = loading(snapshotOf(6));

    const snapshot = await snapshotOrLoaded(failing, load);

    expect(snapshot).toEqual(snapshotOf(6));
    expect(failing.replace).not.toHaveBeenCalled();
    expect(reports).toHaveBeenCalledOnce();
  });

  it("DO の読み取りが 1 秒を超えても返らない時の snapshotOr は、load の値を返し、DO に置きに行かず、1 回報告する", async () => {
    const reports = captureReports();
    const hanging = stub();
    hanging.read.mockImplementation(() => new Promise(() => {}) as never);
    const load = loading(snapshotOf(6));

    const snapshot = await snapshotOrLoaded(hanging, load);

    expect(snapshot).toEqual(snapshotOf(6));
    expect(hanging.replace).not.toHaveBeenCalled();
    expect(reports).toHaveBeenCalledOnce();
  });

  it.each<[string, (teamStub: ReturnType<typeof stub>) => void]>([
    [
      "空",
      (teamStub) => {
        teamStub.read.mockImplementation(() => undefined);
      },
    ],
    [
      "読めない",
      (teamStub) => {
        teamStub.read.mockImplementation(() => {
          throw new Error("DO に届かない");
        });
      },
    ],
  ])(
    "DO が%s時に load の値が schema に合わないと、snapshotOr は SchemaError で失敗し、DO に置かない",
    async (_, arrange) => {
      captureReports();
      const teamStub = stub();
      arrange(teamStub);

      const failure = await snapshotOrFailure(
        teamStub,
        Effect.succeed({ version: Number.POSITIVE_INFINITY, teams: [] }),
      );

      expect(failure._tag).toBe("SchemaError");
      expect(teamStub.replace).not.toHaveBeenCalled();
    },
  );

  it("DO が空で load が失敗した時の snapshotOr は、その失敗で失敗し、DO に置かない", async () => {
    const empty = stub();
    empty.read.mockImplementation(() => undefined);
    const loadFailure = new Error("DB に届かない");

    const failure = await snapshotOrFailure(empty, Effect.fail(loadFailure));

    expect(failure).toBe(loadFailure);
    expect(empty.replace).not.toHaveBeenCalled();
  });

  it("DO に置くのが 1 回目に失敗しても、もう 1 回試して置ければ報告せず、load の値を返す", async () => {
    const reports = captureReports();
    const flaky = stub();
    flaky.read.mockImplementation(() => undefined);
    flaky.replace.mockImplementationOnce(() => {
      throw new Error("DO に届かない");
    });

    const snapshot = await snapshotOrLoaded(flaky, loading(snapshotOf(6)));

    expect(snapshot).toEqual(snapshotOf(6));
    expect(flaky.replace).toHaveBeenCalledTimes(2);
    expect(flaky.replace).toHaveBeenLastCalledWith("w1", snapshotOf(6));
    expect(reports).not.toHaveBeenCalled();
  });

  it("DO に置くのが 2 回とも失敗しても load の値を返し、1 回報告する", async () => {
    const reports = captureReports();
    const failing = stub();
    failing.read.mockImplementation(() => undefined);
    failing.replace.mockImplementation(() => {
      throw new Error("DO に届かない");
    });

    const snapshot = await snapshotOrLoaded(failing, loading(snapshotOf(6)));

    expect(snapshot).toEqual(snapshotOf(6));
    expect(failing.replace).toHaveBeenCalledTimes(2);
    expect(reports).toHaveBeenCalledOnce();
  });

  it("書き込みの後の書き直しが届けば、増えた版の一覧を置き、消さない", async () => {
    const reachable = stub();

    await Effect.runPromise(
      CompanyTeamList.fromStub(() => reachable, "w1").rewrite(snapshotOf(6)),
    );

    expect(reachable.replace).toHaveBeenCalledExactlyOnceWith(
      "w1",
      snapshotOf(6),
    );
    expect(reachable.clear).not.toHaveBeenCalled();
  });

  it("書き込みの後の書き直しが 2 回とも届かないと、DO の一覧を消す", async () => {
    captureReports();
    const failing = stub();
    failing.replace.mockImplementation(() => {
      throw new Error("DO に届かない");
    });

    await Effect.runPromise(
      CompanyTeamList.fromStub(() => failing, "w1").rewrite(snapshotOf(6)),
    );

    expect(failing.clear).toHaveBeenCalledOnce();
  });

  it("書き込みの後の書き直しの値が schema に合わないと、置かずに 1 回報告して DO の一覧を消す", async () => {
    const reports = captureReports();
    const reachable = stub();

    await Effect.runPromise(
      CompanyTeamList.fromStub(() => reachable, "w1").rewrite({
        version: Number.POSITIVE_INFINITY,
        teams: [],
      }),
    );

    expect(reachable.replace).not.toHaveBeenCalled();
    expect(reachable.clear).toHaveBeenCalledOnce();
    expect(reports).toHaveBeenCalledOnce();
  });

  it("消すのが 2 回とも失敗すると、1 回報告する", async () => {
    const reports = captureReports();
    const failing = stub();
    failing.clear.mockImplementation(() => {
      throw new Error("DO に届かない");
    });

    await Effect.runPromise(
      CompanyTeamList.fromStub(() => failing, "w1").clear,
    );

    expect(failing.clear).toHaveBeenCalledTimes(2);
    expect(reports).toHaveBeenCalledOnce();
  });
});

describe("writeTeamList", () => {
  const companyId = fixtureCompanyId("write");
  const stubbedTeamList = () => {
    const stub = teamListStubOf();
    return { stub, teamListOf: companyTeamListBackedBy(stub) };
  };
  const teamNames = async (tx: TestDb) =>
    (
      await tx
        .select({ name: teams.name })
        .from(teams)
        .where(eq(teams.companyId, companyId))
    ).map((team) => team.name);
  const insertTeam = (name: string) => async (tx: Db["Service"]) => {
    await tx.insert(teams).values({ companyId, name });
    return Result.succeed(name);
  };

  it("本体が書いて成功すると、行が残り、版が 1 増え、commit の後に増えた版の一覧で 1 回書き直してから返す", () =>
    withRollback(async (tx) => {
      const { stub, teamListOf } = stubbedTeamList();
      const before = await teamListVersion(tx, companyId);
      const order: string[] = [];
      stub.replace.mockImplementation(async () => {
        await Promise.resolve();
        order.push("replaced");
      });

      const result = await asAppRole(tx, (app) =>
        writeTeamList(app, companyId, teamListOf, insertTeam("書いたチーム")),
      );
      order.push("returned");

      expect(result).toEqual(Result.succeed("書いたチーム"));
      expect(order).toEqual(["replaced", "returned"]);
      const [[, snapshot]] = stub.replace.mock.calls;
      expect(snapshot.version).toBe(before + 1);
      expect(snapshot.teams.map((team) => team.name)).toEqual(["書いたチーム"]);
      expect(await teamNames(tx)).toEqual(["書いたチーム"]);
      expect(await teamListVersion(tx, companyId)).toBe(before + 1);
    }));

  it("本体が書いた後に Result の失敗を返すと、行を戻し、版を変えず、DO を触らない", () =>
    withRollback(async (tx) => {
      const { stub, teamListOf } = stubbedTeamList();
      const before = await teamListVersion(tx, companyId);

      const result = await asAppRole(tx, (app) =>
        writeTeamList(app, companyId, teamListOf, async (scoped) => {
          await insertTeam("戻るチーム")(scoped);
          return Result.fail("rejected" as const);
        }),
      );

      expect(result).toEqual(Result.fail("rejected"));
      expect(await teamNames(tx)).toEqual([]);
      expect(await teamListVersion(tx, companyId)).toBe(before);
      expect(readReplaceClearCounts(stub)).toEqual([0, 0, 0]);
    }));

  it("本体が投げると同じ値で reject し、行を戻し、DO を触らない", () =>
    withRollback(async (tx) => {
      const { stub, teamListOf } = stubbedTeamList();
      const defect = new Error("bug");

      await expect(
        asAppRole(tx, (app) =>
          writeTeamList(app, companyId, teamListOf, async (scoped) => {
            await insertTeam("戻るチーム")(scoped);
            throw defect;
          }),
        ),
      ).rejects.toBe(defect);

      expect(await teamNames(tx)).toEqual([]);
      expect(readReplaceClearCounts(stub)).toEqual([0, 0, 0]);
    }));

  it("transaction が DB を通らずに失敗する (commit したか分からない) と、DbUnavailable を返し、DO の一覧を消す", () =>
    withRollback(async (tx) => {
      const { stub, teamListOf } = stubbedTeamList();
      const cause = new Error("connection terminated");

      const result = await asAppRole(tx, (app) => {
        vi.spyOn(app, "transaction").mockRejectedValueOnce(cause);
        return writeTeamList(
          app,
          companyId,
          teamListOf,
          insertTeam("届かないチーム"),
        );
      });

      expect(result).toEqual(Result.fail(new DbUnavailable({ cause })));
      expect(readReplaceClearCounts(stub)).toEqual([0, 0, 1]);
    }));

  it("版を増やす文を DB が拒むと、TeamServiceError を返し、本体の行を戻し、DO を触らない", () =>
    withRollback(async (tx) => {
      const { stub, teamListOf } = stubbedTeamList();
      await tx.execute(
        sql`alter function bump_company_team_list(varchar) rename to bump_company_team_list_gone`,
      );

      const result = await asAppRole(tx, (app) =>
        writeTeamList(app, companyId, teamListOf, insertTeam("戻るチーム")),
      );

      expect(Result.isFailure(result) && result.failure._tag).toBe(
        "TeamServiceError",
      );
      expect(await teamNames(tx)).toEqual([]);
      expect(readReplaceClearCounts(stub)).toEqual([0, 0, 0]);
    }));
});

describe("一覧の版を上げない本物の commit", () => {
  it("版を上げずに teams を書いた transaction の commit を DB が拒むと、書き込みの口は TeamServiceError を返し、行は残らない (drizzle は COMMIT の失敗も文の失敗と同じく pg のエラーを包んで投げる)", async () => {
    const companyId = fixtureCompanyId("real_commit");

    try {
      const result = await writeInCompanyScope(
        testDb,
        companyId,
        async (tx) => {
          await tx.insert(teams).values({ companyId, name: "残らないチーム" });
          return Result.succeed(undefined);
        },
      );

      expect(Result.isFailure(result) && result.failure._tag).toBe(
        "TeamServiceError",
      );
      expect(
        await testDb.select().from(teams).where(eq(teams.companyId, companyId)),
      ).toEqual([]);
    } finally {
      await testDb.delete(teams).where(eq(teams.companyId, companyId));
    }
  });
});
