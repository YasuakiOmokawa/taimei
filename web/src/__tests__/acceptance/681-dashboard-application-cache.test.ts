import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OpenedDashboard,
  withDashboardAt,
} from "../../app/__tests__/opened-dashboard";
import {
  MANAGER,
  ME_PATH,
  MEMBERS_PATH,
  MEMBERS_ROUTE,
  markedAs,
  SKILL_ID,
  stubApi,
  TEAM_ID,
  TEAM_PATH,
  TEAM_ROUTE,
  TEAMS_PATH,
  TEAMS_ROUTE,
  teamPageWithMyLevel,
  teamsNamed,
} from "../../app/__tests__/stubbed-api";
import { teamCacheOf } from "../../app/dashboard/caches";
import * as AsyncData from "../../dashboard/async-data";
import { ChangedByMutation } from "../../dashboard/changed-by-mutation";

const GET_TEAMS = `GET ${TEAMS_PATH}`;
const GET_TEAM = `GET ${TEAM_PATH}`;

const UNAUTHENTICATED = { _tag: "Unauthenticated" };
const SIX_MINUTES_MS = 6 * 60 * 1000;

const SAVED_LEVEL_3 = {
  skillId: SKILL_ID,
  level: 3,
  wantsToLearn: true,
} as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const valueOf = <Value>(data: AsyncData.AsyncData<Value, string>) =>
  AsyncData.matchData(data, {
    onEmpty: () => undefined,
    onFailure: () => undefined,
    onData: (value) => value,
  });

const teamsOf = ({ model }: OpenedDashboard) =>
  valueOf(model().caches.teams.data);

const teamOf = ({ model }: OpenedDashboard) =>
  valueOf(teamCacheOf(model().caches, TEAM_ID).data);

const myLevelsOf = (dashboard: OpenedDashboard) =>
  teamOf(dashboard)?.team.levels.map(({ level }) => level);

describe("application dashboard の route に入る時の cache", () => {
  it("AC-001 値の無い /dashboard/teams で開くと、チームの一覧の応答が届くまで一覧の値を持たず、届くとその値を持つ", async () => {
    const api = stubApi();
    api.hold(GET_TEAMS);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        expect(api.getCountOf(TEAMS_PATH)).toBe(1);
        expect(teamsOf(dashboard)).toBeUndefined();

        api.release(GET_TEAMS, 0, teamsNamed("開発"));
        yield* dashboard.settle;

        expect(teamsOf(dashboard)).toEqual(teamsNamed("開発"));
      }),
    );
  });

  it.each([
    [TEAMS_ROUTE, [ME_PATH, TEAMS_PATH]],
    [TEAM_ROUTE, [ME_PATH, TEAM_PATH]],
    [MEMBERS_ROUTE, [ME_PATH, MEMBERS_PATH]],
  ])(
    "AC-002 %s を開くと、自分と、その route の値だけを 1 回ずつ取得する",
    async (route, requestedPaths) => {
      const api = stubApi();

      await withDashboardAt(route, () => Effect.void);

      expect(api.getPaths()).toEqual(requestedPaths);
    },
  );

  it("AC-003 前に値を取得した route へもう一度入ると、取り直しの応答を待たずに前の値を持ち、取り直しを 1 回送り、応答が届くと新しい値に替わる", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        api.hold(GET_TEAMS);
        yield* dashboard.enter(TEAMS_ROUTE);

        expect(teamsOf(dashboard)).toEqual(teamsNamed("前の一覧"));

        api.release(GET_TEAMS, 0, teamsNamed("新しい一覧"));
        yield* dashboard.settle;

        expect(teamsOf(dashboard)).toEqual(teamsNamed("新しい一覧"));
        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
      }),
    );
  });

  it("AC-004 後から始めた取得の応答の後に、前に始めた取得の応答が遅れて届いても、後の取得の値のまま変わらない", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        api.hold(GET_TEAMS);
        yield* dashboard.enter(TEAMS_ROUTE);
        yield* dashboard.reflect(
          ChangedByMutation.TeamCreated({ teamId: TEAM_ID }),
        );
        yield* dashboard.enter(TEAMS_ROUTE);
        expect(api.getCountOf(TEAMS_PATH)).toBe(3);

        api.release(GET_TEAMS, 1, teamsNamed("後から始めた取得"));
        yield* dashboard.settle;
        api.release(GET_TEAMS, 0, teamsNamed("前に始めた取得"));
        yield* dashboard.settle;

        expect(teamsOf(dashboard)).toEqual(teamsNamed("後から始めた取得"));
      }),
    );
  });

  it("AC-005 値を取得してから 5 分を超えて時間が進んだ後に同じ route へ入っても、前の値を先に持つ", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        vi.setSystemTime(Date.now() + SIX_MINUTES_MS);
        api.hold(GET_TEAMS);

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(teamsOf(dashboard)).toEqual(teamsNamed("前の一覧"));
      }),
    );
  });

  it.each([
    { timing: "応答が届く前に入っても", entersBeforeResponse: true },
    { timing: "応答が届いた後に入っても", entersBeforeResponse: false },
  ])(
    "AC-006 値の無い route の link に hover すると、その route の値を 1 回取得し、$timing 取得は 1 回のままで、その値を持つ",
    async ({ entersBeforeResponse }) => {
      const api = stubApi();
      const GET_MEMBERS = `GET ${MEMBERS_PATH}`;
      api.hold(GET_MEMBERS);

      await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
        Effect.gen(function* () {
          const release = Effect.sync(() =>
            api.release(GET_MEMBERS, 0, { members: [] }),
          ).pipe(Effect.andThen(dashboard.settle));

          yield* dashboard.play.fire(
            HtmlLocator.role("link", { name: "メンバー" }),
            "pointerenter",
          );
          expect(api.getCountOf(MEMBERS_PATH)).toBe(1);
          if (entersBeforeResponse) {
            yield* dashboard.enter(MEMBERS_ROUTE);
            yield* release;
          } else {
            yield* release;
            yield* dashboard.enter(MEMBERS_ROUTE);
          }

          expect(api.getCountOf(MEMBERS_PATH)).toBe(1);
          expect(valueOf(dashboard.model().caches.members.data)).toEqual({
            members: [],
          });
        }),
      );
    },
  );

  it("AC-007 値の無い route の取得が失敗した後、もう一度その route へ入ると取り直し、届いた値を持つ", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, null, { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        expect(teamsOf(dashboard)).toBeUndefined();
        yield* dashboard.enter(MEMBERS_ROUTE);
        api.replyTo(GET_TEAMS, teamsNamed("開発"));

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        expect(teamsOf(dashboard)).toEqual(teamsNamed("開発"));
      }),
    );
  });

  it("AC-008 前の値が在る route の、裏の取り直しが失敗しても、前の値を持ち続ける", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        api.replyTo(GET_TEAMS, null, { status: 503 });

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        expect(teamsOf(dashboard)).toEqual(teamsNamed("前の一覧"));
      }),
    );
  });
});

describe("application dashboard が document を離れる時", () => {
  it("AC-009 API が 401 を返すと、今の path と query を callbackUrl にした /auth へ document ごと移る", async () => {
    const api = stubApi();
    api.replyTo(`GET ${ME_PATH}`, UNAUTHENTICATED, { status: 401 });
    api.replyTo(GET_TEAMS, UNAUTHENTICATED, { status: 401 });

    await withDashboardAt(`${TEAMS_ROUTE}?tab=1`, ({ browser }) =>
      Effect.sync(() => {
        expect(browser.location.assign).toHaveBeenCalledWith(
          `/auth?callbackUrl=${encodeURIComponent("/dashboard/teams?tab=1")}`,
        );
      }),
    );
  });

  it("AC-010 応答の session の印が最初の応答と違うと、document を読み直す", async () => {
    const api = stubApi();
    api.replyTo(`GET ${ME_PATH}`, MANAGER, markedAs("company_a u_1"));
    api.replyTo(GET_TEAMS, teamsNamed("開発"), markedAs("company_a u_1"));

    await withDashboardAt(TEAMS_ROUTE, ({ browser, enter }) =>
      Effect.gen(function* () {
        expect(browser.location.reload).not.toHaveBeenCalled();
        api.replyTo(
          `GET ${MEMBERS_PATH}`,
          { members: [] },
          markedAs("company_b u_1"),
        );

        yield* enter(MEMBERS_ROUTE);

        expect(browser.location.reload).toHaveBeenCalled();
      }),
    );
  });
});

describe("application dashboard が、更新が変えたものを cache に反映する時", () => {
  const withTeamOpenedAfterTeams = (
    api: ReturnType<typeof stubApi>,
    body: (dashboard: OpenedDashboard) => ReturnType<OpenedDashboard["enter"]>,
  ) => {
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));
    return withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      dashboard.enter(TEAM_ROUTE).pipe(Effect.andThen(body(dashboard))),
    );
  };

  const nextTeamsEntryWaitsForRefetch = (
    api: ReturnType<typeof stubApi>,
    dashboard: OpenedDashboard,
  ) =>
    Effect.gen(function* () {
      yield* dashboard.enter(MEMBERS_ROUTE);
      const getsBefore = api.getCountOf(TEAMS_PATH);
      api.hold(GET_TEAMS);
      yield* dashboard.enter(TEAMS_ROUTE);
      expect(api.getCountOf(TEAMS_PATH)).toBe(getsBefore + 1);
      expect(teamsOf(dashboard)).toBeUndefined();
      api.release(GET_TEAMS, 0, teamsNamed("取り直した一覧"));
      yield* dashboard.settle;
      expect(teamsOf(dashboard)).toEqual(teamsNamed("取り直した一覧"));
    });

  it("AC-012 チームの一覧を変えた更新を反映すると、取得を送らず、今持つ一覧の値は残り、次に一覧へ入ると取り直しの応答が届くまで前の値を持たない", async () => {
    const api = stubApi();

    await withTeamOpenedAfterTeams(api, (dashboard) =>
      Effect.gen(function* () {
        const getsBefore = api.getPaths();

        yield* dashboard.reflect(
          ChangedByMutation.TeamCreated({ teamId: TEAM_ID }),
        );

        expect(api.getPaths()).toEqual(getsBefore);
        expect(teamsOf(dashboard)).toEqual(teamsNamed("前の一覧"));
        yield* nextTeamsEntryWaitsForRefetch(api, dashboard);
      }),
    );
  });

  it("AC-013 チームを変えた更新を反映すると、そのチームを 1 回取り直し、応答が届くまで前の値を持ち、届くと新しい値に替わる。次に一覧へ入ると、取り直しの応答が届くまで前の値を持たない", async () => {
    const api = stubApi();

    await withTeamOpenedAfterTeams(api, (dashboard) =>
      Effect.gen(function* () {
        api.hold(GET_TEAM);

        yield* dashboard.reflect(ChangedByMutation.Team({ teamId: TEAM_ID }));

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        expect(teamOf(dashboard)).toEqual(teamPageWithMyLevel(1));
        api.release(GET_TEAM, 0, teamPageWithMyLevel(2));
        yield* dashboard.settle;
        expect(teamOf(dashboard)).toEqual(teamPageWithMyLevel(2));
        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* nextTeamsEntryWaitsForRefetch(api, dashboard);
      }),
    );
  });

  it("AC-014 チームを消した更新を反映すると、取得を送らず、次にそのチームへ入ると前の値を持たずに取り直し、次に一覧へ入ると取り直しの応答が届くまで前の値を持たない", async () => {
    const api = stubApi();

    await withTeamOpenedAfterTeams(api, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        const getsBefore = api.getPaths();

        yield* dashboard.reflect(
          ChangedByMutation.TeamDeleted({ teamId: TEAM_ID }),
        );

        expect(api.getPaths()).toEqual(getsBefore);
        yield* nextTeamsEntryWaitsForRefetch(api, dashboard);
        api.hold(GET_TEAM);
        yield* dashboard.enter(TEAM_ROUTE);
        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        expect(teamOf(dashboard)).toBeUndefined();
        api.release(
          GET_TEAM,
          0,
          { _tag: "TeamNotFound", teamId: TEAM_ID },
          { status: 404 },
        );
        yield* dashboard.settle;
        expect(teamOf(dashboard)).toBeUndefined();
      }),
    );
  });

  const savedMyLevels = ChangedByMutation.MyLevels({
    teamId: TEAM_ID,
    myUserId: MANAGER.userId,
    entries: [SAVED_LEVEL_3],
  });

  it("AC-015 自分のレベルを保存した更新を反映すると、取得を送らず、そのチームの値の自分のレベルが保存した値に替わり、次に一覧へ入ると前の値を先に持つ", async () => {
    const api = stubApi();

    await withTeamOpenedAfterTeams(api, (dashboard) =>
      Effect.gen(function* () {
        const getsBefore = api.getPaths();

        yield* dashboard.reflect(savedMyLevels);

        expect(api.getPaths()).toEqual(getsBefore);
        expect(teamOf(dashboard)?.team.levels).toEqual([
          { userId: MANAGER.userId, ...SAVED_LEVEL_3 },
        ]);
        api.hold(GET_TEAMS);
        yield* dashboard.enter(TEAMS_ROUTE);
        expect(teamsOf(dashboard)).toEqual(teamsNamed("前の一覧"));
      }),
    );
  });

  it("AC-016 自分のレベルの保存の前に始まったチームの取得の応答が、保存を反映した後に届いても、保存した値を持ち続け、保存の後に取り直した値に替わる", async () => {
    const api = stubApi();

    await withTeamOpenedAfterTeams(api, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(TEAMS_ROUTE);
        api.hold(GET_TEAM);
        yield* dashboard.enter(TEAM_ROUTE);
        expect(api.getCountOf(TEAM_PATH)).toBe(2);

        yield* dashboard.reflect(savedMyLevels);
        expect(api.getCountOf(TEAM_PATH)).toBe(3);
        api.release(GET_TEAM, 0, teamPageWithMyLevel(1));
        yield* dashboard.settle;

        expect(myLevelsOf(dashboard)).toEqual([3]);
        api.release(GET_TEAM, 1, teamPageWithMyLevel(2));
        yield* dashboard.settle;
        expect(myLevelsOf(dashboard)).toEqual([2]);
      }),
    );
  });
});

describe("application dashboard の URL と link", () => {
  it("AC-018 /dashboard で開くと、履歴を増やさずに URL を /dashboard/teams に置き換える", async () => {
    stubApi();

    await withDashboardAt("/dashboard", ({ history }) =>
      Effect.sync(() => {
        expect(history.entries()).toEqual([TEAMS_ROUTE]);
      }),
    );
  });
});
