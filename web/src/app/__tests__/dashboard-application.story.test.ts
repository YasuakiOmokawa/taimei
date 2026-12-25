import { Effect, Layer, ManagedRuntime, Option, Result } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_HEADER } from "../../../../src/spa-contract";
import * as AsyncData from "../../dashboard/async-data";
import { ChangedByMutation } from "../../dashboard/changed-by-mutation";
import * as Mutation from "../../dashboard/mutation";
import { SpaHttpClient } from "../../shared/spa-http-client";
import {
  type Caches,
  emptyCaches,
  enterRoute,
  prefetchRoute,
  reflectChange,
  type Step,
  settleLoad,
  teamCacheOf,
} from "../dashboard/caches";
import { Load, LoadOutcome, LoadTarget, SettledLoad } from "../dashboard/load";
import { mutationAt } from "../dashboard/mutations";
import { DashboardRoute } from "../dashboard/route";
import { type OpenedDashboard, withDashboardAt } from "./opened-dashboard";
import {
  CREATED_TEAM_ID,
  MANAGER,
  ME_PATH,
  MEMBERS,
  MEMBERS_ROUTE,
  markedAs,
  OTHER_TEAM_ID,
  SKILL_ID,
  stubApi,
  TEAM_ID,
  TEAM_PATH,
  TEAM_ROUTE,
  TEAMS_PATH,
  TEAMS_ROUTE,
  teamPageWithMyLevel,
  teamsNamed,
} from "./stubbed-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ORIGIN = "https://app.example.com";

const TEAMS = DashboardRoute.Teams();
const TEAM = DashboardRoute.Team({ params: { teamId: TEAM_ID } });
const MEMBERS_PAGE = DashboardRoute.Members();
const NO_SUCH_PAGE = DashboardRoute.NotFound({
  params: { "*": "no-such-page" },
});

const TEAM_TARGET = LoadTarget.Team({ teamId: TEAM_ID });

const SAVED_LEVEL_3 = {
  skillId: SKILL_ID,
  level: 3,
  wantsToLearn: true,
} as const;

const TEAM_CREATED = ChangedByMutation.TeamCreated({
  teamId: CREATED_TEAM_ID,
});
const TEAM_CHANGED = ChangedByMutation.Team({ teamId: TEAM_ID });
const TEAM_DELETED = ChangedByMutation.TeamDeleted({ teamId: TEAM_ID });
const SAVED_MY_LEVELS = ChangedByMutation.MyLevels({
  teamId: TEAM_ID,
  myUserId: MANAGER.userId,
  entries: [SAVED_LEVEL_3],
});

const teamsLoaded = (request: number, name: string) =>
  settleLoad(
    SettledLoad.Teams({ request, result: Result.succeed(teamsNamed(name)) }),
  );

const teamsFailed = (request: number, failureMessage: string) =>
  settleLoad(
    SettledLoad.Teams({ request, result: Result.fail(failureMessage) }),
  );

const teamLoaded = (request: number, level: 0 | 1 | 2 | 3) =>
  settleLoad(
    SettledLoad.Team({
      teamId: TEAM_ID,
      request,
      result: Result.succeed(teamPageWithMyLevel(level)),
    }),
  );

const teamFailed = (request: number, failureMessage: string) =>
  settleLoad(
    SettledLoad.Team({
      teamId: TEAM_ID,
      request,
      result: Result.fail(failureMessage),
    }),
  );

const received = (start: Caches, ...steps: readonly Step[]) =>
  steps.reduce((caches, step) => step(caches).caches, start);

const after = (start: Caches, step: Step) => step(start);

const pageLoadsOf = (loads: ReturnType<Step>["loads"]) =>
  loads.filter(({ target }) => target._tag !== "Me");

const teamsOf = ({ teams }: Caches) =>
  Option.getOrUndefined(AsyncData.getData(teams.data));

const teamOf = (caches: Caches, teamId: string = TEAM_ID) =>
  Option.getOrUndefined(AsyncData.getData(teamCacheOf(caches, teamId).data));

const myLevelsOf = (caches: Caches) =>
  teamOf(caches)?.team.levels.map(({ level }) => level);

const teamsOpened = received(emptyCaches, enterRoute(TEAMS));
const teamsShown = received(teamsOpened, teamsLoaded(1, "前の一覧"));
const teamsShownThenLeft = received(teamsShown, enterRoute(MEMBERS_PAGE));
const teamShown = received(teamsShown, enterRoute(TEAM), teamLoaded(1, 1));

const expectNextTeamsEntryWaitsForRefetch = (start: Caches) => {
  const entered = after(start, enterRoute(TEAMS));

  expect(teamsOf(entered.caches)).toBeUndefined();
  expect(pageLoadsOf(entered.loads)).toEqual([
    { target: LoadTarget.Teams(), request: 2 },
  ]);
  expect(
    teamsOf(received(entered.caches, teamsLoaded(2, "取り直した一覧"))),
  ).toEqual(teamsNamed("取り直した一覧"));
};

describe("route に入る時の cache", () => {
  it.each([
    [TEAMS_ROUTE, TEAMS, [LoadTarget.Me(), LoadTarget.Teams()]],
    [
      `/dashboard/teams/${TEAM_ID}`,
      TEAM,
      [LoadTarget.Me(), LoadTarget.Team({ teamId: TEAM_ID })],
    ],
    [MEMBERS_ROUTE, MEMBERS_PAGE, [LoadTarget.Me(), LoadTarget.Members()]],
    ["/dashboard/no-such-page", NO_SUCH_PAGE, [LoadTarget.Me()]],
  ])(
    "%s で開くと、自分と、その route の値だけを取得する",
    (_, route, targets) => {
      expect(after(emptyCaches, enterRoute(route)).loads).toEqual(
        targets.map((target) => ({ target, request: 1 })),
      );
    },
  );

  it("値の無い route に入ると、取得が済むまで値を持たず、取得した値を持ち、失敗を持たない", () => {
    expect(teamsOf(teamsOpened)).toBeUndefined();

    const loaded = received(teamsOpened, teamsLoaded(1, "開発"));

    expect(teamsOf(loaded)).toEqual(teamsNamed("開発"));
    expect(AsyncData.getError(loaded.teams.data)).toEqual(Option.none());
  });

  it("取得の済んだ route に入ると、取り直しを待たずに前の値を持ち、裏で 1 回取り直す", () => {
    const { caches, loads } = after(teamsShownThenLeft, enterRoute(TEAMS));

    expect(teamsOf(caches)).toEqual(teamsNamed("前の一覧"));
    expect(pageLoadsOf(loads)).toEqual([
      { target: LoadTarget.Teams(), request: 2 },
    ]);
    expect(teamsOf(received(caches, teamsLoaded(2, "取り直した一覧")))).toEqual(
      teamsNamed("取り直した一覧"),
    );
  });

  it("裏で取り直している最中の route に入っても、取り直しを足さず、前の値を持つ", () => {
    const { caches, loads } = after(
      received(teamsShownThenLeft, enterRoute(TEAMS), enterRoute(MEMBERS_PAGE)),
      enterRoute(TEAMS),
    );

    expect(loads).toEqual([]);
    expect(teamsOf(caches)).toEqual(teamsNamed("前の一覧"));
  });

  it("更新で古くした route に入ると、古くする前の値を持たず、取り直した値を持つ", () => {
    expectNextTeamsEntryWaitsForRefetch(
      received(teamsShownThenLeft, reflectChange(TEAM_CREATED)),
    );
  });

  it("古くした route の取り直しを待つ間にもう一度入っても、取り直しを足さず、前の値を持たない", () => {
    const { caches, loads } = after(
      received(
        teamsShownThenLeft,
        reflectChange(TEAM_CREATED),
        enterRoute(TEAMS),
        enterRoute(MEMBERS_PAGE),
      ),
      enterRoute(TEAMS),
    );

    expect(loads).toEqual([]);
    expect(teamsOf(caches)).toBeUndefined();
  });

  const outdatedWhileRefetching = received(
    teamsShownThenLeft,
    enterRoute(TEAMS),
    reflectChange(TEAM_CREATED),
    enterRoute(MEMBERS_PAGE),
  );

  it("古くする前に始まった取得が進行中でも、古くした後に入ると取り直し、前に始まった取得の応答を捨てる", () => {
    const { caches, loads } = after(outdatedWhileRefetching, enterRoute(TEAMS));
    const afterOldResponse = received(
      caches,
      teamsLoaded(2, "古くする前に始まった取得"),
    );

    expect(loads).toEqual([{ target: LoadTarget.Teams(), request: 3 }]);
    expect(teamsOf(afterOldResponse)).toBeUndefined();
    expect(
      teamsOf(received(afterOldResponse, teamsLoaded(3, "古くした後の取得"))),
    ).toEqual(teamsNamed("古くした後の取得"));
  });

  it("後から始めた取得の応答の後に、前に始めた取得の応答が届いても、後の値のまま変えない", () => {
    expect(
      teamsOf(
        received(
          outdatedWhileRefetching,
          enterRoute(TEAMS),
          teamsLoaded(3, "後から始めた取得"),
          teamsLoaded(2, "前に始めた取得"),
        ),
      ),
    ).toEqual(teamsNamed("後から始めた取得"));
  });

  it("取り直しを待つ間に古くし直すと、届いた値を持ち、次に入る時も取り直しを待つ", () => {
    const outdatedAgain = received(
      teamsShownThenLeft,
      reflectChange(TEAM_CREATED),
      enterRoute(TEAMS),
      reflectChange(TEAM_CREATED),
      teamsLoaded(2, "古くし直す前に始まった取得"),
      enterRoute(MEMBERS_PAGE),
    );
    expect(teamsOf(outdatedAgain)).toEqual(
      teamsNamed("古くし直す前に始まった取得"),
    );

    const { caches, loads } = after(outdatedAgain, enterRoute(TEAMS));

    expect(teamsOf(caches)).toBeUndefined();
    expect(loads).toEqual([{ target: LoadTarget.Teams(), request: 3 }]);
  });

  it("裏の取り直しが失敗しても、前の値を持ち続け、失敗の文言も持つ", () => {
    const failed = received(
      teamsShownThenLeft,
      enterRoute(TEAMS),
      teamsFailed(2, "チームを取得できませんでした"),
    );

    expect(teamsOf(failed)).toEqual(teamsNamed("前の一覧"));
    expect(AsyncData.getError(failed.teams.data)).toEqual(
      Option.some("チームを取得できませんでした"),
    );
  });

  it("裏の取り直しが失敗した route に入ると、取り直しを待たずに前の値を持ち、もう一度取り直す", () => {
    const { caches, loads } = after(
      received(
        teamsShownThenLeft,
        enterRoute(TEAMS),
        teamsFailed(2, "チームを取得できませんでした"),
        enterRoute(MEMBERS_PAGE),
      ),
      enterRoute(TEAMS),
    );

    expect(teamsOf(caches)).toEqual(teamsNamed("前の一覧"));
    expect(loads).toEqual([{ target: LoadTarget.Teams(), request: 3 }]);
  });

  it("値の無い取得が失敗すると、値を持たず、失敗の文言を持つ", () => {
    const failed = received(
      teamsOpened,
      teamsFailed(1, "チームを取得できませんでした"),
    );

    expect(teamsOf(failed)).toBeUndefined();
    expect(AsyncData.getError(failed.teams.data)).toEqual(
      Option.some("チームを取得できませんでした"),
    );
  });

  it("取得が失敗した route にもう一度入ると、取り直し、その値を持つ", () => {
    const { caches, loads } = after(
      received(
        teamsOpened,
        teamsFailed(1, "チームを取得できませんでした"),
        enterRoute(MEMBERS_PAGE),
      ),
      enterRoute(TEAMS),
    );

    expect(loads).toEqual([{ target: LoadTarget.Teams(), request: 2 }]);
    expect(teamsOf(received(caches, teamsLoaded(2, "開発")))).toEqual(
      teamsNamed("開発"),
    );
  });

  it("別のチームの route に入ると、前に見たチームの値を出さずに、そのチームを取得する", () => {
    const { caches, loads } = after(
      teamShown,
      enterRoute(DashboardRoute.Team({ params: { teamId: OTHER_TEAM_ID } })),
    );

    expect(loads).toEqual([
      { target: LoadTarget.Team({ teamId: OTHER_TEAM_ID }), request: 1 },
    ]);
    expect(teamOf(caches, OTHER_TEAM_ID)).toBeUndefined();
    expect(teamOf(caches)).toEqual(teamPageWithMyLevel(1));
  });

  it("入る route を変えるたびに、自分も裏で取り直す", () => {
    const meShown = received(
      teamsShown,
      settleLoad(
        SettledLoad.Me({ request: 1, result: Result.succeed(MANAGER) }),
      ),
    );

    const { caches, loads } = after(meShown, enterRoute(MEMBERS_PAGE));

    expect(loads).toEqual([
      { target: LoadTarget.Me(), request: 2 },
      { target: LoadTarget.Members(), request: 1 },
    ]);
    expect(AsyncData.getData(caches.me.data)).toEqual(Option.some(MANAGER));
    expect(
      AsyncData.getData(
        received(
          caches,
          settleLoad(
            SettledLoad.Members({
              request: 1,
              result: Result.succeed(MEMBERS),
            }),
          ),
        ).members.data,
      ),
    ).toEqual(Option.some(MEMBERS));
  });
});

describe("link に hover した時の先読み", () => {
  const hovered = prefetchRoute(TEAM);

  it("値の無い route の link に hover すると、その route の値を取得する", () => {
    const { caches, loads } = after(teamsShown, hovered);

    expect(loads).toEqual([{ target: TEAM_TARGET, request: 1 }]);
    expect(teamOf(received(caches, teamLoaded(1, 1)))).toEqual(
      teamPageWithMyLevel(1),
    );
  });

  it.each([
    ["応答が届く前に", received(teamsShown, hovered)],
    ["応答が届いた後に", received(teamsShown, hovered, teamLoaded(1, 1))],
  ])("先読みした route へ %s入っても、取り直さない", (_, prefetched) => {
    expect(after(prefetched, enterRoute(TEAM)).loads).toEqual([]);
  });

  it("先読みした route へ入った後、もう一度入ると、裏で取り直す", () => {
    const enteredOnce = received(
      teamsShown,
      hovered,
      teamLoaded(1, 1),
      enterRoute(TEAM),
      enterRoute(TEAMS),
      teamsLoaded(2, "前の一覧"),
    );

    expect(after(enteredOnce, enterRoute(TEAM)).loads).toEqual([
      { target: TEAM_TARGET, request: 2 },
    ]);
  });

  it.each([
    ["値の在る route", teamShown, TEAM],
    [
      "更新が古くした route",
      received(teamShown, reflectChange(TEAM_CREATED)),
      TEAMS,
    ],
    ["cache を持たない route", teamsShown, NO_SUCH_PAGE],
  ])("%s の link に hover しても、取得しない", (_, shown, route) => {
    expect(after(shown, prefetchRoute(route))).toEqual({
      caches: shown,
      loads: [],
    });
  });
});

describe("更新が変えたものを cache に反映する", () => {
  it("一覧を変えた更新を反映すると、一覧を取り直さず、チームも取り直さず、次に一覧へ入る時に取り直しを待つ", () => {
    const { caches, loads } = after(teamShown, reflectChange(TEAM_CREATED));

    expect(loads).toEqual([]);
    expect(teamsOf(caches)).toEqual(teamsNamed("前の一覧"));
    expectNextTeamsEntryWaitsForRefetch(caches);
  });

  it("チームを変えた更新を反映すると、一覧を古くし、前の値を持ったままチームを取り直す", () => {
    const { caches, loads } = after(teamShown, reflectChange(TEAM_CHANGED));

    expect(loads).toEqual([{ target: TEAM_TARGET, request: 2 }]);
    expect(teamOf(caches)).toEqual(teamPageWithMyLevel(1));
    expect(teamOf(received(caches, teamLoaded(2, 2)))).toEqual(
      teamPageWithMyLevel(2),
    );
    expectNextTeamsEntryWaitsForRefetch(caches);
  });

  it("チームを変えた更新の後の取り直しが失敗しても、前の値を持ち続ける", () => {
    expect(
      teamOf(
        received(
          teamShown,
          reflectChange(TEAM_CHANGED),
          teamFailed(2, "チームを取得できませんでした"),
        ),
      ),
    ).toEqual(teamPageWithMyLevel(1));
  });

  const refetchingOnEntry = received(
    teamShown,
    enterRoute(TEAMS),
    enterRoute(TEAM),
  );

  it("チームの取得が進行中でも、チームを変えた更新を反映すると取り直し、前に始まった取得の応答を捨てる", () => {
    const { caches, loads } = after(
      refetchingOnEntry,
      reflectChange(TEAM_CHANGED),
    );

    expect(loads).toEqual([{ target: TEAM_TARGET, request: 3 }]);
    expect(teamOf(received(caches, teamLoaded(2, 0)))).toEqual(
      teamPageWithMyLevel(1),
    );
    expect(
      teamOf(received(caches, teamLoaded(2, 0), teamLoaded(3, 2))),
    ).toEqual(teamPageWithMyLevel(2));
  });

  it("チームを消した更新を反映すると、一覧と消したチームを古くし、チームを取り直さない", () => {
    const { caches, loads } = after(teamShown, reflectChange(TEAM_DELETED));

    expect(loads).toEqual([]);
    expect(teamOf(caches)).toEqual(teamPageWithMyLevel(1));
    expectNextTeamsEntryWaitsForRefetch(caches);
  });

  it("チームを消した更新を反映した後にそのチームへ入ると、前の値を持たずに取り直しを待ち、見つからない文言を持つ", () => {
    const { caches, loads } = after(
      received(teamShown, reflectChange(TEAM_DELETED), enterRoute(TEAMS)),
      enterRoute(TEAM),
    );
    const notFound = received(caches, teamFailed(2, "チームが見つかりません"));

    expect(teamOf(caches)).toBeUndefined();
    expect(loads).toEqual([{ target: TEAM_TARGET, request: 2 }]);
    expect(teamOf(notFound)).toBeUndefined();
    expect(AsyncData.getError(teamCacheOf(notFound, TEAM_ID).data)).toEqual(
      Option.some("チームが見つかりません"),
    );
  });

  it("自分のレベルを保存した更新を反映すると、チームを取り直さずに保存した値を書き、一覧を古くしない", () => {
    const { caches, loads } = after(teamShown, reflectChange(SAVED_MY_LEVELS));

    expect(loads).toEqual([]);
    expect(teamOf(caches)?.team.levels).toEqual([
      { userId: MANAGER.userId, ...SAVED_LEVEL_3 },
    ]);
    expect(teamsOf(received(caches, enterRoute(TEAMS)))).toEqual(
      teamsNamed("前の一覧"),
    );
  });

  it("保存した自分のレベルは、同じチームのほかの人の記入を変えない", () => {
    const { team, members } = teamPageWithMyLevel(1);
    const colleague = {
      userId: "u_2",
      skillId: SKILL_ID,
      level: 2 as const,
      wantsToLearn: false,
    };

    expect(
      teamOf(
        received(
          teamsShown,
          enterRoute(TEAM),
          settleLoad(
            SettledLoad.Team({
              teamId: TEAM_ID,
              request: 1,
              result: Result.succeed({
                team: { ...team, levels: [colleague] },
                members,
              }),
            }),
          ),
          reflectChange(SAVED_MY_LEVELS),
        ),
      )?.team.levels,
    ).toEqual([colleague, { userId: MANAGER.userId, ...SAVED_LEVEL_3 }]);
  });

  it("保存を反映した後にチームへ入り直すと、取り直した値に替わる", () => {
    const { caches, loads } = after(
      received(teamShown, reflectChange(SAVED_MY_LEVELS), enterRoute(TEAMS)),
      enterRoute(TEAM),
    );

    expect(myLevelsOf(caches)).toEqual([3]);
    expect(loads).toEqual([{ target: TEAM_TARGET, request: 2 }]);
    expect(myLevelsOf(received(caches, teamLoaded(2, 2)))).toEqual([2]);
  });

  it("保存を反映した後の取り直しが失敗し、次の取り直しも失敗しても、保存した値を持つ", () => {
    expect(
      myLevelsOf(
        received(
          teamShown,
          reflectChange(SAVED_MY_LEVELS),
          enterRoute(TEAMS),
          enterRoute(TEAM),
          teamFailed(2, "チームを取得できませんでした"),
          enterRoute(TEAMS),
          enterRoute(TEAM),
          teamFailed(3, "チームを取得できませんでした"),
        ),
      ),
    ).toEqual([3]);
  });

  it("保存の前に始まった取得の応答が保存の後に届いても、保存した値を持ち、保存の後に取り直した値に替わる", () => {
    const { caches, loads } = after(
      refetchingOnEntry,
      reflectChange(SAVED_MY_LEVELS),
    );
    const afterOldResponse = received(caches, teamLoaded(2, 1));

    expect(loads).toEqual([{ target: TEAM_TARGET, request: 3 }]);
    expect(myLevelsOf(afterOldResponse)).toEqual([3]);
    expect(myLevelsOf(received(afterOldResponse, teamLoaded(3, 2)))).toEqual([
      2,
    ]);
  });

  it("保存を反映した後に別の route へ移っても、保存した値を持つ", () => {
    expect(
      myLevelsOf(
        received(
          teamShown,
          reflectChange(SAVED_MY_LEVELS),
          enterRoute(MEMBERS_PAGE),
        ),
      ),
    ).toEqual([3]);
  });

  it("値を持たないチームの保存を反映しても、取得を始めない", () => {
    expect(after(teamsShown, reflectChange(SAVED_MY_LEVELS)).loads).toEqual([]);
  });

  it("自分のレベルの変更に、契約に無い level を渡すと型エラーになる (bun run typecheck で見る)", () => {
    const withStringLevel = () =>
      ChangedByMutation.MyLevels({
        teamId: TEAM_ID,
        myUserId: MANAGER.userId,
        // @ts-expect-error level は契約の 0〜3 の数
        entries: [{ skillId: SKILL_ID, level: "2", wantsToLearn: false }],
      });

    expect(withStringLevel).toBeDefined();
  });
});

describe("document を離れる", () => {
  it("ログインが要る応答を受けると、ログインへ移る", async () => {
    const api = stubApi();
    api.replyTo(
      `GET ${TEAMS_PATH}`,
      { _tag: "Unauthenticated" },
      { status: 401 },
    );

    await withDashboardAt(TEAMS_ROUTE, ({ browser }) =>
      Effect.sync(() => {
        expect(browser.location.assign.mock.calls).toEqual([
          [`/auth?callbackUrl=${encodeURIComponent(TEAMS_ROUTE)}`],
        ]);
      }),
    );
  });

  it("session が変わった応答を受けると、document を読み直す", async () => {
    const api = stubApi();
    api.replyTo(`GET ${ME_PATH}`, MANAGER, markedAs("company_a u_1"));
    api.replyTo(
      `GET ${TEAMS_PATH}`,
      teamsNamed("開発"),
      markedAs("company_b u_1"),
    );

    await withDashboardAt(TEAMS_ROUTE, ({ browser }) =>
      Effect.sync(() => {
        expect(browser.location.reload).toHaveBeenCalledExactlyOnceWith();
      }),
    );
  });

  it("/dashboard で開くと、自分を取得し、URL を /dashboard/teams に置き換える", async () => {
    const api = stubApi();

    await withDashboardAt("/dashboard", ({ history }) =>
      Effect.sync(() => {
        expect(history.entries()).toEqual([TEAMS_ROUTE]);
      }),
    );

    expect(api.getPaths()).toEqual([ME_PATH, TEAMS_PATH]);
  });

  it("表示中の画面への link を押し直すと、取り直し、窓を先頭へ戻す", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ browser, enter }) =>
      Effect.gen(function* () {
        yield* enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        expect(browser.scrollTo.mock.calls).toEqual([
          [{ top: 0, behavior: "instant" }],
        ]);
      }),
    );
  });
});

const entriesAfter = async (
  changed: ChangedByMutation,
  openedAt: string,
  leavesFor?: string,
) => {
  stubApi();
  return withDashboardAt(openedAt, ({ enter, reflect, history }) =>
    Effect.gen(function* () {
      if (leavesFor !== undefined) {
        yield* enter(leavesFor);
      }
      yield* reflect(changed);
      return history.entries();
    }),
  );
};

describe("チームの作成の成功", () => {
  it("作ったチームの画面へ移る", async () => {
    expect(await entriesAfter(TEAM_CREATED, TEAMS_ROUTE)).toEqual([
      TEAMS_ROUTE,
      `/dashboard/teams/${CREATED_TEAM_ID}`,
    ]);
  });
});

describe("チームの削除の成功", () => {
  it("消したチームの画面にいれば、一覧へ移る", async () => {
    expect(await entriesAfter(TEAM_DELETED, TEAM_ROUTE)).toEqual([
      TEAM_ROUTE,
      TEAMS_ROUTE,
    ]);
  });

  it("成功が届く前に別の画面へ移っていれば、その画面のまま", async () => {
    expect(await entriesAfter(TEAM_DELETED, TEAM_ROUTE, MEMBERS_ROUTE)).toEqual(
      [TEAM_ROUTE, MEMBERS_ROUTE],
    );
  });
});

describe("更新の送信", () => {
  const addSkillTo = (teamId: string) =>
    Mutation.Sent.AddSkill({ teamId, name: "設計" });
  const skillsRequestOf = (teamId: string) =>
    `POST /api/teams/${teamId}/skills`;
  const statusOf = ({ model }: OpenedDashboard, sent: Mutation.Sent) =>
    mutationAt(model().mutations, sent)._tag;

  it("送信中にもう一度送っても、要求は 1 回で、ほかのチームの同じ更新は送れる", async () => {
    const api = stubApi();
    for (const teamId of [TEAM_ID, OTHER_TEAM_ID]) {
      api.hold(skillsRequestOf(teamId));
    }

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.submit(addSkillTo(TEAM_ID));
        yield* dashboard.submit(addSkillTo(TEAM_ID));
        yield* dashboard.submit(addSkillTo(OTHER_TEAM_ID));

        expect(
          [TEAM_ID, OTHER_TEAM_ID].map(
            (teamId) => api.sentTo(skillsRequestOf(teamId)).length,
          ),
        ).toEqual([1, 1]);
      }),
    );
  });

  it("別の画面へ移ると、送信中の更新は続け、失敗の文言は消す", async () => {
    const api = stubApi();
    api.hold(skillsRequestOf(TEAM_ID));
    api.replyTo(`PATCH ${TEAM_PATH}`, {}, { status: 500 });
    const rename = Mutation.Sent.RenameTeam({ teamId: TEAM_ID, name: "営業" });

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.submit(rename);
        yield* dashboard.submit(addSkillTo(TEAM_ID));
        expect(statusOf(dashboard, rename)).toBe("Rejected");

        yield* dashboard.enter(MEMBERS_ROUTE);

        expect(statusOf(dashboard, rename)).toBe("Idle");
        expect(statusOf(dashboard, addSkillTo(TEAM_ID))).toBe("Submitting");

        const getsBefore = api.getCountOf(TEAM_PATH);
        api.release(skillsRequestOf(TEAM_ID), 0, {});
        yield* dashboard.settle;

        expect(statusOf(dashboard, addSkillTo(TEAM_ID))).toBe("Idle");
        expect(api.getCountOf(TEAM_PATH)).toBe(getsBefore + 1);
      }),
    );
  });
});

describe("取得の Command", () => {
  const stubFetch = (respond: () => Response) => {
    vi.stubGlobal("fetch", async () => respond());
  };

  const startClient = () =>
    ManagedRuntime.make(
      Load.layer.pipe(Layer.provide(SpaHttpClient.layer(ORIGIN))),
    );

  const run = (target: LoadTarget, request = 1, client = startClient()) =>
    client.runPromise(Load.make({ target, request }).effect);

  const settled = (load: SettledLoad) => LoadOutcome.Settled({ load });

  const resultOf = (outcome: LoadOutcome) =>
    LoadOutcome.is("Settled")(outcome) ? outcome.load.result : undefined;

  it("契約に宣言した失敗で取得が終わると、その失敗の文言を結果に持つ", async () => {
    stubFetch(() =>
      Response.json({ _tag: "TeamNotFound", teamId: TEAM_ID }, { status: 404 }),
    );

    expect(await run(TEAM_TARGET, 4)).toEqual(
      settled(
        SettledLoad.Team({
          teamId: TEAM_ID,
          request: 4,
          result: Result.fail("チームが見つかりません"),
        }),
      ),
    );
  });

  it.each([
    [LoadTarget.Me(), "画面を読み込めませんでした"],
    [LoadTarget.Teams(), "チームを取得できませんでした"],
    [TEAM_TARGET, "チームを取得できませんでした"],
    [LoadTarget.Members(), "メンバー一覧を取得できませんでした"],
  ])(
    "契約に無い応答 (本文の無い 500) で取得が終わると、その取得の既定の文言を結果に持つ (%#)",
    async (target, failureMessage) => {
      stubFetch(() => new Response(null, { status: 500 }));

      expect(resultOf(await run(target))).toEqual(Result.fail(failureMessage));
    },
  );

  it("通信できずに取得が終わると、その取得の既定の文言を結果に持つ", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

    expect(resultOf(await run(LoadTarget.Teams()))).toEqual(
      Result.fail("チームを取得できませんでした"),
    );
  });

  it("取得した値を、要求の番号と一緒に結果に持つ", async () => {
    stubFetch(() => Response.json(teamsNamed("開発")));

    expect(await run(LoadTarget.Teams(), 7)).toEqual(
      settled(
        SettledLoad.Teams({
          request: 7,
          result: Result.succeed(teamsNamed("開発")),
        }),
      ),
    );
  });

  const EVERY_TARGET = [
    LoadTarget.Me(),
    LoadTarget.Teams(),
    TEAM_TARGET,
    LoadTarget.Members(),
  ];

  it.each(EVERY_TARGET)(
    "どの取得も、401 の応答はログインが要ることとして届く (%#)",
    async (target) => {
      stubFetch(() =>
        Response.json({ _tag: "Unauthenticated" }, { status: 401 }),
      );

      expect(await run(target)).toEqual(LoadOutcome.RequiredSignIn());
    },
  );

  it.each(EVERY_TARGET)(
    "どの取得も、503 SessionUnverified は、ログインの画面へ移さず、確かめられなかった文言を結果に持つ (%#)",
    async (target) => {
      stubFetch(() =>
        Response.json({ _tag: "SessionUnverified" }, { status: 503 }),
      );

      expect(resultOf(await run(target))).toEqual(
        Result.fail(
          "ログインの状態を確かめられませんでした。時間をおいてもう一度お試しください",
        ),
      );
    },
  );

  it("チームの取得は、id を escape して path に入れる", async () => {
    const api = stubApi();

    await run(LoadTarget.Team({ teamId: "../members" }));

    expect(api.getPaths()).toEqual(["/api/teams/..%2Fmembers"]);
  });

  const stubFetchOfChangedSession = (lastMark = "company_b u_1") => {
    const marks = ["company_a u_1", lastMark];
    stubFetch(() =>
      Response.json(MANAGER, {
        headers: { [SESSION_HEADER]: marks.shift() ?? "" },
      }),
    );
  };

  it.each(EVERY_TARGET)(
    "どの取得も、session の印が最初に受けた印と変わると、session が変わったこととして届く (%#)",
    async (target) => {
      stubFetchOfChangedSession();
      const client = startClient();
      await run(LoadTarget.Me(), 1, client);

      expect(await run(target, 1, client)).toEqual(
        LoadOutcome.ChangedSession(),
      );
    },
  );

  it("session の印が同じなら、取得した値が届く", async () => {
    stubFetchOfChangedSession("company_a u_1");
    const client = startClient();
    await run(LoadTarget.Me(), 1, client);

    expect(resultOf(await run(LoadTarget.Me(), 2, client))).toEqual(
      Result.succeed(MANAGER),
    );
  });

  it("別のタブで事業所や user を切り替えた後に、session の印が最初に受けた印と変わると、session が変わったこととして届く", async () => {
    stubFetchOfChangedSession();
    const client = startClient();

    expect([
      await run(LoadTarget.Me(), 1, client),
      await run(LoadTarget.Me(), 2, client),
    ]).toEqual([
      settled(SettledLoad.Me({ request: 1, result: Result.succeed(MANAGER) })),
      LoadOutcome.ChangedSession(),
    ]);
  });
});
