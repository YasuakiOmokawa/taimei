import { Effect, Option } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OpenedDashboard,
  withDashboardAt,
} from "../../app/__tests__/opened-dashboard";
import {
  MANAGER,
  MEMBERS_ROUTE,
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
import * as AsyncData from "../../dashboard/async-data";
import { ChangedByMutation } from "../../dashboard/changed-by-mutation";

const GET_TEAMS = `GET ${TEAMS_PATH}`;
const GET_TEAM = `GET ${TEAM_PATH}`;
const PUT_MY_LEVELS = `PUT ${TEAM_PATH}/my-levels`;
const FAILED = { status: 500 };

const DESIGN = { id: SKILL_ID, name: "設計" };
const BUILD = { id: "00000000-0000-4000-8000-000000000a02", name: "実装" };
const TESTING = { id: "00000000-0000-4000-8000-000000000a03", name: "テスト" };
const COLLEAGUE = { userId: "u_3", name: "鈴木 一郎" };

const PAGE_OF_THREE_SKILLS = {
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [DESIGN, BUILD, TESTING],
    assignedUserIds: [MANAGER.userId, COLLEAGUE.userId],
    levels: [
      {
        userId: MANAGER.userId,
        skillId: DESIGN.id,
        level: 2,
        wantsToLearn: false,
      },
      {
        userId: COLLEAGUE.userId,
        skillId: DESIGN.id,
        level: 3,
        wantsToLearn: true,
      },
    ],
  },
  members: [{ userId: MANAGER.userId, name: MANAGER.name }, COLLEAGUE],
};

const SENT = [
  { skillId: DESIGN.id, level: 3, wantsToLearn: false },
  { skillId: BUILD.id, level: 0, wantsToLearn: true },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

const nth = (locator: Locator.Locator, index: number) =>
  Locator.make(`${locator.description} #${index}`, (root) =>
    locator.all(root).slice(index, index + 1),
  );

const loading = HtmlLocator.role("status");
const alert = HtmlLocator.role("alert");
const teamList = HtmlLocator.role("list");
const link = (name: string) => HtmlLocator.role("link", { name });
const pageHeading = HtmlLocator.role("heading", { level: 1 });
const levelSelect = (skillName: string) =>
  HtmlLocator.label(`${skillName} のレベル`);
const wantsToLearnOf = (skillName: string) =>
  HtmlLocator.label(`${skillName} を学びたい`);
const matrixRow = (index: number) =>
  nth(Locator.inside(Locator.tag("tbody"), Locator.tag("tr")), index);
const summaryCell = (index: number) =>
  nth(Locator.inside(Locator.tag("tfoot"), Locator.tag("td")), index);

const rowText = ({ play }: OpenedDashboard, index: number) =>
  Locator.textOf(play.root.get(matrixRow(index)));

const outdateTeams = ({ reflect }: OpenedDashboard) =>
  reflect(ChangedByMutation.TeamCreated({ teamId: TEAM_ID }));

const saveMyLevel = ({ play }: OpenedDashboard, level: string) =>
  play
    .change(levelSelect(DESIGN.name), level)
    .pipe(Effect.andThen(play.submit(levelSelect(DESIGN.name))));

const expectLoadingWithoutList = ({ play }: OpenedDashboard) =>
  play
    .expect(loading)
    .toHaveCount(1)
    .pipe(Effect.andThen(play.expect(teamList).toBeAbsent()));

describe("#722 12-1 dashboard の cache の振る舞い", () => {
  it("値の無いチームの一覧の route に入ると、応答が届くまで一覧の値を持たず、届くとその値を持つ", async () => {
    const api = stubApi();
    api.hold(GET_TEAMS);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        expect(api.getCountOf(TEAMS_PATH)).toBe(1);
        yield* expectLoadingWithoutList(dashboard);

        api.release(GET_TEAMS, 0, teamsNamed("開発"));
        yield* dashboard.settle;

        yield* dashboard.play.expect(teamList).toHaveText("開発");
      }),
    );
  });

  it("値の在る一覧の route に入り直すと、前の値を持ったまま取得を 1 つ送り、応答が届くと新しい値を持つ", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* enter(MEMBERS_ROUTE);
        api.hold(GET_TEAMS);
        yield* enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        yield* play.expect(teamList).toHaveText("前の一覧");

        api.release(GET_TEAMS, 0, teamsNamed("新しい一覧"));
        yield* settle;

        yield* play.expect(teamList).toHaveText("新しい一覧");
      }),
    );
  });

  it("前の値を持ったままの取得が失敗すると、前の値と失敗の文言を持つ", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, enter, model } = dashboard;
        yield* enter(MEMBERS_ROUTE);
        api.replyTo(GET_TEAMS, {}, FAILED);

        yield* enter(TEAMS_ROUTE);

        yield* play.expect(teamList).toHaveText("前の一覧");
        expect(
          Option.getOrUndefined(AsyncData.getError(model().caches.teams.data)),
        ).toBe("チームを取得できませんでした");
      }),
    );
  });

  it("値の無いチームの link に hover すると取得を 1 つ送り、応答の後に入っても取得を送らず、もう 1 度入ると送る", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter }) =>
      Effect.gen(function* () {
        yield* play.fire(link("開発"), "pointerenter");
        expect(api.getCountOf(TEAM_PATH)).toBe(1);

        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(1);
        yield* play.expect(levelSelect(DESIGN.name)).toHaveValue("1");

        yield* enter(TEAMS_ROUTE);
        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
      }),
    );
  });

  it("先読みの応答の前にその route に入ると、取得を増やさず、応答が届くとその値を持つ", async () => {
    const api = stubApi();
    api.hold(GET_TEAM);

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter, settle }) =>
      Effect.gen(function* () {
        yield* play.fire(link("開発"), "pointerenter");
        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(1);
        yield* play.expect(loading).toHaveCount(1);

        api.release(GET_TEAM, 0, teamPageWithMyLevel(2));
        yield* settle;

        yield* play.expect(levelSelect(DESIGN.name)).toHaveValue("2");
      }),
    );
  });

  it("値の在る一覧の link に hover しても取得を送らない", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter }) =>
      Effect.gen(function* () {
        yield* enter(MEMBERS_ROUTE);

        yield* play.fire(link("チーム"), "pointerenter");

        expect(api.getCountOf(TEAMS_PATH)).toBe(1);
      }),
    );
  });

  it("先読みが失敗したチームの route に入ると、取得を 1 つ送る", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAM, {}, FAILED);

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter }) =>
      Effect.gen(function* () {
        yield* play.fire(link("開発"), "pointerenter");
        api.hold(GET_TEAM);

        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(loading).toHaveCount(1);
        yield* play
          .expect(Locator.text("チームを取得できませんでした"))
          .toBeAbsent();
      }),
    );
  });

  it("更新で一覧を古くした後に一覧の route に入ると、前の値を持たずに取得を待つ", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        yield* outdateTeams(dashboard);
        api.hold(GET_TEAMS);

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        yield* expectLoadingWithoutList(dashboard);
      }),
    );
  });

  it("取得の途中で一覧を古くし、その応答が届いた後に入ると、前の値を持たずに取得を待つ", async () => {
    const api = stubApi();
    api.hold(GET_TEAMS);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        yield* outdateTeams(dashboard);
        api.release(GET_TEAMS, 0, teamsNamed("古くした一覧"));
        yield* dashboard.settle;

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        yield* expectLoadingWithoutList(dashboard);
      }),
    );
  });

  it("後から始めた取得の前に送った取得の応答は捨て、後から始めた取得の値を持つ", async () => {
    const api = stubApi();
    api.hold(GET_TEAMS);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(MEMBERS_ROUTE);
        yield* outdateTeams(dashboard);
        yield* dashboard.enter(TEAMS_ROUTE);

        api.release(GET_TEAMS, 1, teamsNamed("新しい一覧"));
        yield* dashboard.settle;
        api.release(GET_TEAMS, 0, teamsNamed("古い一覧"));
        yield* dashboard.settle;

        yield* dashboard.play.expect(teamList).toHaveText("新しい一覧");
      }),
    );
  });

  it("チームの取得の途中でなければ、自分のレベルの保存の成功は取得を送らずに保存した値を持つ", async () => {
    const api = stubApi();
    api.replyTo(PUT_MY_LEVELS, {});

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* saveMyLevel(dashboard, "3");

        expect(api.sentTo(PUT_MY_LEVELS)).toHaveLength(1);
        expect(api.getCountOf(TEAM_PATH)).toBe(1);
        expect(rowText(dashboard, 0)).toContain("◎");
      }),
    );
  });

  it("チームの取得の途中なら、自分のレベルの保存の成功は取得をもう 1 つ送る", async () => {
    const api = stubApi();
    api.replyTo(PUT_MY_LEVELS, {});

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(TEAMS_ROUTE);
        api.hold(GET_TEAM);
        yield* dashboard.enter(TEAM_ROUTE);

        yield* saveMyLevel(dashboard, "3");

        expect(api.getCountOf(TEAM_PATH)).toBe(3);
        expect(rowText(dashboard, 0)).toContain("◎");
        api.release(GET_TEAM, 0, teamPageWithMyLevel(1));
        yield* dashboard.settle;
        expect(rowText(dashboard, 0)).toContain("◎");
      }),
    );
  });
});

describe("#722 12-4 送信中だけ意味のある値", () => {
  it("保存の応答を待つ間は星取表の自分の行に送った値を描き、失敗すると保存した値に戻す", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAM, PAGE_OF_THREE_SKILLS);
    api.hold(PUT_MY_LEVELS);

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, settle } = dashboard;
        yield* play.click(wantsToLearnOf(BUILD.name));
        yield* saveMyLevel(dashboard, "3");

        expect(rowText(dashboard, 0)).toContain("◎");
        expect(rowText(dashboard, 0)).toContain("学");

        api.release(PUT_MY_LEVELS, 0, {}, FAILED);
        yield* settle;

        expect(rowText(dashboard, 0)).toContain("○");
        expect(rowText(dashboard, 0)).not.toContain("◎");
      }),
    );
  });
});

describe("#722 12-4 確認の付いた更新の取り消し", () => {
  const removeDesign = HtmlLocator.role("button", {
    name: `${DESIGN.name} を削除`,
  });

  it("確認を取り消した時の Message は失敗の文言を持たず、受けると送信の前の失敗の文言に戻る", async () => {
    const api = stubApi();
    const remove = `DELETE /api/skills/${DESIGN.id}`;
    api.replyTo(remove, {}, FAILED);

    await withDashboardAt(TEAM_ROUTE, ({ play, browser }) =>
      Effect.gen(function* () {
        yield* play.click(removeDesign);
        yield* play.expect(alert).toHaveText("スキルを削除できませんでした");
        browser.confirm.mockReturnValueOnce(false);

        yield* play.click(removeDesign);

        expect(browser.confirm).toHaveBeenCalledTimes(2);
        expect(api.sentTo(remove)).toHaveLength(1);
        yield* play.expect(alert).toHaveText("スキルを削除できませんでした");
      }),
    );
  });

  it.each([
    ["スキルの削除", removeDesign, `DELETE /api/skills/${DESIGN.id}`],
    [
      "外す",
      HtmlLocator.role("button", { name: `${COLLEAGUE.name} を外す` }),
      `DELETE ${TEAM_PATH}/assignments/${COLLEAGUE.userId}`,
    ],
    [
      "チームの削除",
      HtmlLocator.role("button", { name: "チームを削除" }),
      `DELETE ${TEAM_PATH}`,
    ],
  ])(
    "未送信の%sの確認を取り消すと、未送信に戻り、button は押せる",
    async (_, button, request) => {
      const api = stubApi();
      api.replyTo(GET_TEAM, PAGE_OF_THREE_SKILLS);

      await withDashboardAt(TEAM_ROUTE, ({ play, browser }) =>
        Effect.gen(function* () {
          browser.confirm.mockReturnValueOnce(false);

          yield* play.click(button);

          expect(browser.confirm).toHaveBeenCalledTimes(1);
          expect(api.sentTo(request)).toEqual([]);
          yield* play.expect(button).toHaveAttribute("aria-disabled", false);
          yield* play.expect(button).toBeDisabled(false);
          yield* play.expect(alert).toBeAbsent();
        }),
      );
    },
  );
});

describe("#722 12-6 星取表の升の未記入", () => {
  it("星取表は未記入の升に「—」と「未記入」、記入済みの升に記号とレベルの名前と学びたいを描き、偏りと学びたいの数は記入済みの升だけを数える", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAM, PAGE_OF_THREE_SKILLS);

    await withDashboardAt(TEAM_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play
          .expect(matrixRow(0))
          .toHaveText("山田 花子○一人でできる—未記入—未記入");
        yield* play
          .expect(matrixRow(1))
          .toHaveText("鈴木 一郎◎学教えられる、学びたい—未記入—未記入");
        yield* play.expect(summaryCell(0)).toHaveText("");
        yield* play.expect(summaryCell(1)).toHaveText("偏り");
        yield* play.expect(summaryCell(2)).toHaveText("偏り");
        yield* play.expect(summaryCell(3)).toHaveText("1");
        yield* play.expect(summaryCell(4)).toHaveText("0");
        yield* play.expect(summaryCell(5)).toHaveText("0");
      }),
    );
  });

  it("未記入のスキルの select は「—: 未記入」を選び、未記入のまま学びたいだけを付けて保存すると、未経験と学びたいを送り、未記入のままのスキルは送らない", async () => {
    const api = stubApi({ ...MANAGER, canManage: false });
    api.replyTo(GET_TEAM, PAGE_OF_THREE_SKILLS);
    api.replyTo(PUT_MY_LEVELS, {}, FAILED);

    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play.expect(levelSelect(BUILD.name)).toHaveValue("");
        yield* play
          .expect(
            nth(
              Locator.inside(levelSelect(BUILD.name), Locator.tag("option")),
              0,
            ),
          )
          .toHaveText("—: 未記入");
        yield* play.expect(levelSelect(TESTING.name)).toHaveValue("");

        yield* play.click(wantsToLearnOf(BUILD.name));
        yield* saveMyLevel(dashboard, "3");

        expect(api.sentTo(PUT_MY_LEVELS)).toEqual([{ levels: SENT }]);
      }),
    );
  });
});
