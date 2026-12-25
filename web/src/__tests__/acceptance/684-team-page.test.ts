import { Effect, type Scope } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator, type TestHost } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OpenedDashboard,
  withDashboardAt,
} from "../../app/__tests__/opened-dashboard";
import {
  MANAGER,
  ME_PATH,
  markedAs,
  OTHER_TEAM_ID,
  stubApi,
  TEAM_ID,
  TEAMS_ROUTE,
} from "../../app/__tests__/stubbed-api";

const teamPathOf = (teamId: string) => `/api/teams/${teamId}`;
const savePathOf = (teamId: string) => `/api/teams/${teamId}/my-levels`;
const routeOf = (teamId: string) => `/dashboard/teams/${teamId}`;
const TEAM_A_PATH = teamPathOf(TEAM_ID);
const TEAM_B_PATH = teamPathOf(OTHER_TEAM_ID);
const SAVE_A_PATH = savePathOf(TEAM_ID);
const TEAM_A_ROUTE = routeOf(TEAM_ID);
const TEAM_B_ROUTE = routeOf(OTHER_TEAM_ID);

const GET_ME = `GET ${ME_PATH}`;
const GET_TEAM_A = `GET ${TEAM_A_PATH}`;
const GET_TEAM_B = `GET ${TEAM_B_PATH}`;
const PUT_SAVE_A = `PUT ${SAVE_A_PATH}`;

const ME = { userId: MANAGER.userId, name: MANAGER.name, canManage: false };
const COLLEAGUE = { userId: "u_3", name: "鈴木 一郎" };
const UNASSIGNED = { userId: "u_4", name: "田中 三郎" };

const DESIGN = { id: "00000000-0000-4000-8000-000000000a01", name: "設計" };
const BUILD = { id: "00000000-0000-4000-8000-000000000a02", name: "実装" };
const TESTING = { id: "00000000-0000-4000-8000-000000000a03", name: "テスト" };

const TEAM_A_PAGE = {
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [DESIGN, BUILD, TESTING],
    assignedUserIds: [COLLEAGUE.userId, ME.userId],
    levels: [
      { userId: ME.userId, skillId: DESIGN.id, level: 2, wantsToLearn: false },
      {
        userId: COLLEAGUE.userId,
        skillId: DESIGN.id,
        level: 3,
        wantsToLearn: true,
      },
      {
        userId: COLLEAGUE.userId,
        skillId: BUILD.id,
        level: 1,
        wantsToLearn: false,
      },
    ],
  },
  members: [{ userId: ME.userId, name: ME.name }, COLLEAGUE, UNASSIGNED],
};

const TEAM_B_PAGE = {
  team: {
    id: OTHER_TEAM_ID,
    name: "営業",
    skills: [{ id: "00000000-0000-4000-8000-000000000b01", name: "接客" }],
    assignedUserIds: [ME.userId],
    levels: [],
  },
  members: [{ userId: ME.userId, name: ME.name }],
};

const withTeam = (
  page: typeof TEAM_A_PAGE,
  team: Partial<typeof TEAM_A_PAGE.team>,
) => ({ team: { ...page.team, ...team }, members: page.members });

const SAVED = {};
const UNAUTHENTICATED = { _tag: "Unauthenticated" };
const NOT_ASSIGNED = { _tag: "NotAssigned" };
const TEAM_NOT_FOUND = { _tag: "TeamNotFound", teamId: TEAM_ID };

const SAVED_ENTRIES = [
  { skillId: DESIGN.id, level: 3, wantsToLearn: false },
  { skillId: BUILD.id, level: 0, wantsToLearn: true },
];

const BACK_LINK_CLASS_OF_REACT =
  "inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground";
const LEVEL_SELECT_CLASS_OF_REACT =
  "rounded-md border-input font-symbol text-sm";

afterEach(() => {
  vi.unstubAllGlobals();
});

const nth = (locator: Locator.Locator, index: number) =>
  Locator.make(
    `${locator.description} の ${index} 番目`,
    <N extends Locator.Node>(root: N) =>
      Locator.all(root, locator).slice(index, index + 1),
  );

const within = (container: Locator.Locator, tag: string) =>
  Locator.inside(container, Locator.tag(tag));

const main = Locator.tag("main");
const pageHeading = HtmlLocator.role("heading", { level: 1 });
const matrixHeading = HtmlLocator.role("heading", { name: "星取表" });
const myLevelsHeading = HtmlLocator.role("heading", { name: "自分のレベル" });
const backLink = Locator.inside(
  main,
  Locator.and(Locator.tag("a"), Locator.attr("href", TEAMS_ROUTE)),
);
const saveButton = HtmlLocator.role("button", { name: "保存" });
const myLevelsForm = Locator.tag("form");
const levelSelectOf = (skillName: string) =>
  HtmlLocator.label(`${skillName} のレベル`);
const wantsToLearnOf = (skillName: string) =>
  HtmlLocator.label(`${skillName} を学びたい`);
const optionsOf = (skillName: string) =>
  within(levelSelectOf(skillName), "option");
const tables = Locator.tag("table");
const columnHeaders = within(Locator.tag("thead"), "th");
const rowHeaders = within(Locator.tag("tbody"), "th");
const rowOf = (index: number) => nth(within(Locator.tag("tbody"), "tr"), index);
const myRow = rowOf(0);
const footRowOf = (index: number) =>
  nth(within(Locator.tag("tfoot"), "tr"), index);
const SKILL_COUNT = TEAM_A_PAGE.team.skills.length;
const footCellOf = (row: number, column: number) =>
  nth(within(Locator.tag("tfoot"), "td"), row * SKILL_COUNT + column);
const alerts = HtmlLocator.role("alert");

type Api = ReturnType<typeof stubApi>;

type Body<E> = (
  dashboard: OpenedDashboard,
  api: Api,
) => Effect.Effect<void, E, Scope.Scope | TestHost.TestHost>;

const withTeamA = <E>(
  body: Body<E>,
  { api = stubApi(ME), page = TEAM_A_PAGE as unknown } = {},
) => {
  api.replyTo(GET_TEAM_A, page);
  return withDashboardAt(TEAM_A_ROUTE, (dashboard) => body(dashboard, api));
};

const expectClassesOfReact = (
  { play }: OpenedDashboard,
  target: Locator.Locator,
  classNames: string,
) =>
  Effect.forEach(
    classNames.split(" "),
    (className) =>
      play
        .expect(Locator.and(target, Locator.className(className)))
        .toHaveCount(1),
    { discard: true },
  );

const fillAndSave = ({ play }: OpenedDashboard) =>
  play
    .change(levelSelectOf(DESIGN.name), "3")
    .pipe(
      Effect.andThen(play.click(wantsToLearnOf(BUILD.name))),
      Effect.andThen(play.submit(myLevelsForm)),
    );

const moveToTeamB = ({ play, enter }: OpenedDashboard, api: Api) =>
  Effect.gen(function* () {
    api.replyTo(GET_TEAM_B, TEAM_B_PAGE);
    yield* enter(TEAM_B_ROUTE);
    expect(api.getCountOf(TEAM_B_PATH)).toBe(1);
    yield* play.expect(pageHeading).toHaveText("営業");
  });

describe("チームの page の表示", () => {
  it("AC-001 チームの応答が届くと、チームの名前の見出しと、一覧へ戻る「チーム」の link (今と同じ class、aria-hidden の icon) を描く", async () => {
    await withTeamA((dashboard) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(backLink).toHaveText("チーム");
        yield* expectClassesOfReact(
          dashboard,
          backLink,
          BACK_LINK_CLASS_OF_REACT,
        );
        yield* play
          .expect(within(backLink, "svg"))
          .toHaveAttribute("aria-hidden", "true");
      }),
    );
  });

  it("AC-002 星取表の列の見出しはメンバーとスキルの名前 (スキルの順)、行の見出しは割り当てたメンバーの名前 (メンバー一覧の順) である", async () => {
    await withTeamA(({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(matrixHeading).toExist();
        yield* play.expect(tables).toHaveCount(1);
        yield* play.expect(columnHeaders).toHaveCount(4);
        yield* play.expect(nth(columnHeaders, 0)).toHaveText("メンバー");
        yield* play.expect(nth(columnHeaders, 1)).toHaveText(DESIGN.name);
        yield* play.expect(nth(columnHeaders, 2)).toHaveText(BUILD.name);
        yield* play.expect(nth(columnHeaders, 3)).toHaveText(TESTING.name);
        yield* play.expect(rowHeaders).toHaveCount(2);
        yield* play.expect(nth(rowHeaders, 0)).toHaveText(ME.name);
        yield* play.expect(nth(rowHeaders, 1)).toHaveText(COLLEAGUE.name);
      }),
    );
  });

  it("AC-003 記入済みの cell は記号とレベルの名前、学びたいなら「学」と「、学びたい」、未記入は「—」と「未記入」を描く", async () => {
    await withTeamA(({ play }) =>
      Effect.gen(function* () {
        yield* play
          .expect(myRow)
          .toHaveText(`${ME.name}○一人でできる—未記入—未記入`);
        yield* play
          .expect(rowOf(1))
          .toHaveText(
            `${COLLEAGUE.name}◎学教えられる、学びたい△支援があればできる—未記入`,
          );
      }),
    );
  });

  it("AC-004 偏りの行は、一人でできる以上が 1 人以下のスキルにだけ「偏り」を描き、学びたいの行は人数を描く", async () => {
    await withTeamA(({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(footRowOf(0)).toHaveText(/偏り/);
        yield* play.expect(footCellOf(0, 0)).toHaveText("");
        yield* play.expect(footCellOf(0, 1)).toHaveText("偏り");
        yield* play.expect(footCellOf(0, 2)).toHaveText("偏り");
        yield* play.expect(footRowOf(1)).toHaveText(/学びたい/);
        yield* play.expect(footCellOf(1, 0)).toHaveText("1");
        yield* play.expect(footCellOf(1, 1)).toHaveText("0");
        yield* play.expect(footCellOf(1, 2)).toHaveText("0");
      }),
    );
  });

  it("AC-005 表の下に、レベルを高い順に並べ、未記入・学びたい・偏りを添えた凡例を描く", async () => {
    await withTeamA(({ play }) =>
      play
        .expect(
          Locator.and(
            Locator.tag("p"),
            Locator.className("text-xs"),
            Locator.className("text-muted-foreground"),
          ),
        )
        .toHaveText(
          "◎ 教えられる○ 一人でできる△ 支援があればできる空欄 未経験— 未記入学 学びたい偏り 一人でできる以上の人が 1 人以下",
        ),
    );
  });

  it.each([
    ["スキルが無い", withTeam(TEAM_A_PAGE, { skills: [], levels: [] })],
    [
      "割り当てたメンバーが居ない",
      withTeam(TEAM_A_PAGE, { assignedUserIds: [], levels: [] }),
    ],
  ])(
    "AC-007 %s と、星取表の section に案内を描き、表を描かない",
    async (_, page) => {
      await withTeamA(
        ({ play }) =>
          Effect.gen(function* () {
            yield* play.expect(matrixHeading).toExist();
            yield* play
              .expect(main)
              .toHaveText(
                /下のスキルを足してメンバーを割り当てると、ここに星取表が出ます/,
              );
            yield* play.expect(tables).toHaveCount(0);
          }),
        { page },
      );
    },
  );

  it("AC-008 自分が割り当てられていなければ、自分のレベルの見出しも保存の button も描かない", async () => {
    await withTeamA(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(matrixHeading).toExist();
          yield* play.expect(myLevelsHeading).toBeAbsent();
          yield* play.expect(saveButton).toBeAbsent();
        }),
      {
        page: withTeam(TEAM_A_PAGE, { assignedUserIds: [COLLEAGUE.userId] }),
      },
    );
  });

  it("AC-009 自分が割り当てられていれば、自分のレベルの見出しと説明、スキルごとの select と checkbox (保存した値)、submit の保存の button を描く", async () => {
    await withTeamA((dashboard) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play.expect(myLevelsHeading).toExist();
        yield* play
          .expect(main)
          .toHaveText(/記入すると星取表の自分の行に出ます/);
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("2");
        yield* expectClassesOfReact(
          dashboard,
          levelSelectOf(DESIGN.name),
          LEVEL_SELECT_CLASS_OF_REACT,
        );
        yield* play.expect(levelSelectOf(BUILD.name)).toHaveValue("");
        yield* play.expect(levelSelectOf(TESTING.name)).toHaveValue("");
        yield* play.expect(wantsToLearnOf(DESIGN.name)).toBeChecked(false);
        yield* play
          .expect(wantsToLearnOf(DESIGN.name))
          .toHaveAttribute("type", "checkbox");
        yield* play.expect(nth(Locator.tag("label"), 0)).toHaveText(/学びたい/);
        yield* play.expect(saveButton).toHaveAttributes({
          type: "submit",
          disabled: false,
          "aria-disabled": false,
        });
      }),
    );
  });

  it("AC-010 記入済みのスキルの選択肢は 4 つで、未記入のスキルは先頭に空の値の「—: 未記入」を持つ", async () => {
    await withTeamA(({ play }) =>
      Effect.gen(function* () {
        const designOptions = optionsOf(DESIGN.name);
        const buildOptions = optionsOf(BUILD.name);
        yield* play.expect(designOptions).toHaveCount(4);
        yield* play.expect(nth(designOptions, 0)).toHaveText("空欄: 未経験");
        yield* play
          .expect(nth(designOptions, 1))
          .toHaveText("△: 支援があればできる");
        yield* play.expect(nth(designOptions, 2)).toHaveText("○: 一人でできる");
        yield* play.expect(nth(designOptions, 3)).toHaveText("◎: 教えられる");
        yield* play.expect(buildOptions).toHaveCount(5);
        yield* play.expect(nth(buildOptions, 0)).toHaveText("—: 未記入");
        yield* play.expect(nth(buildOptions, 0)).toHaveAttribute("value", "");
        yield* play.expect(levelSelectOf(BUILD.name)).toHaveValue("");
      }),
    );
  });

  it("AC-027 チームの取得が TeamNotFound で失敗すると、「チーム」の link と「チームが見つかりません」を描き、見出しを描かない", async () => {
    const api = stubApi(ME);
    api.replyTo(GET_TEAM_A, TEAM_NOT_FOUND, { status: 404 });

    await withDashboardAt(TEAM_A_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(backLink).toHaveText("チーム");
        yield* play.expect(main).toHaveText(/チームが見つかりません/);
        yield* play.expect(pageHeading).toBeAbsent();
      }),
    );
  });
});

describe("自分のレベルの保存", () => {
  it("AC-011 記入して保存すると、保存を 1 回送り、記入済みのスキルは選んだレベル、学びたいだけのスキルはレベル 0 で、何も無いスキルは送らない", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(PUT_SAVE_A, SAVED);

        yield* fillAndSave(dashboard);

        expect(api.sentTo(PUT_SAVE_A)).toEqual([{ levels: SAVED_ENTRIES }]);
      }),
    );
  });

  it("AC-012 保存の応答を待つ間、星取表の自分の行は送った値を描き、保存の button は無効である", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.hold(PUT_SAVE_A);

        yield* fillAndSave(dashboard);

        expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);
        yield* play.expect(myRow).toHaveText(/◎/);
        yield* play.expect(myRow).toHaveText(/学/);
        yield* play.expect(myRow).toHaveText(/^[^○]*$/);
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", "true");
      }),
    );
  });

  it("AC-013 保存が成功すると、自分の行は送った値のまま、保存の button は有効に戻り、チームを取り直さない", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PUT_SAVE_A, SAVED);
        expect(api.getCountOf(TEAM_A_PATH)).toBe(1);

        yield* fillAndSave(dashboard);

        yield* play.expect(myRow).toHaveText(/◎/);
        yield* play.expect(myRow).toHaveText(/学/);
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", false);
        yield* play.expect(alerts).toHaveCount(0);
        expect(api.getCountOf(TEAM_A_PATH)).toBe(1);
      }),
    );
  });

  it("AC-014 保存の前に始まったチームの取得が進行中に保存が成功すると、チームの取得をもう 1 回送る", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { enter, settle } = dashboard;
        yield* enter(TEAMS_ROUTE);
        api.hold(GET_TEAM_A);
        yield* enter(TEAM_A_ROUTE);
        expect(api.getCountOf(TEAM_A_PATH)).toBe(2);
        api.replyTo(PUT_SAVE_A, SAVED);

        yield* fillAndSave(dashboard);

        expect(api.getCountOf(TEAM_A_PATH)).toBe(3);
        api.release(GET_TEAM_A, 0, TEAM_A_PAGE);
        api.release(GET_TEAM_A, 1, TEAM_A_PAGE);
        yield* settle;
      }),
    );
  });

  it("AC-015 保存が NotAssigned で失敗すると、alert に今と同じ文言を描き、自分の行は前の値に戻り、select と checkbox は記入した値のままである", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PUT_SAVE_A, NOT_ASSIGNED, { status: 403 });

        yield* fillAndSave(dashboard);

        yield* play.expect(alerts).toHaveCount(1);
        yield* play
          .expect(alerts)
          .toHaveText("チームに割り当てられた人だけが記入できます");
        yield* play.expect(myRow).toHaveText(/○/);
        yield* play.expect(myRow).toHaveText(/^[^◎学]*$/);
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("3");
        yield* play.expect(wantsToLearnOf(BUILD.name)).toBeChecked();
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", false);
      }),
    );
  });

  it("AC-016 保存が契約の外の失敗で終わると、alert に「保存できませんでした」を描く", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(PUT_SAVE_A, {}, { status: 500 });

        yield* fillAndSave(dashboard);

        yield* dashboard.play.expect(alerts).toHaveText("保存できませんでした");
      }),
    );
  });

  it("AC-017 保存の応答を待つ間にもう一度送信しても、保存の要求は 1 回のままである", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, settle } = dashboard;
        api.hold(PUT_SAVE_A);
        yield* fillAndSave(dashboard);
        expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);

        yield* play.submit(myLevelsForm);
        api.release(PUT_SAVE_A, 0, SAVED);
        yield* settle;

        expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);
      }),
    );
  });

  it("保存の応答を待つ間に選び直して送信しても、自分の行は先に送った値のままである", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.hold(PUT_SAVE_A);
        yield* fillAndSave(dashboard);

        yield* play.change(levelSelectOf(DESIGN.name), "1");
        yield* play.submit(myLevelsForm);

        yield* play.expect(myRow).toHaveText(/◎/);
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("1");
        expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);
      }),
    );
  });

  it("AC-018 未記入のスキルに学びたいだけを付けて保存した後、学びたいを外して保存すると、2 回目はレベル 0・学びたい無しを送る", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PUT_SAVE_A, SAVED);
        yield* play.click(wantsToLearnOf(BUILD.name));
        yield* play.submit(myLevelsForm);

        yield* play.click(wantsToLearnOf(BUILD.name));
        yield* play.submit(myLevelsForm);

        const design = {
          skillId: DESIGN.id,
          level: 2,
          wantsToLearn: false,
        };
        expect(api.sentTo(PUT_SAVE_A)).toEqual([
          {
            levels: [
              design,
              { skillId: BUILD.id, level: 0, wantsToLearn: true },
            ],
          },
          {
            levels: [
              design,
              { skillId: BUILD.id, level: 0, wantsToLearn: false },
            ],
          },
        ]);
      }),
    );
  });

  it("AC-025 保存の応答が 401 だと、今の path を callbackUrl にした /auth へ document ごと移る", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(PUT_SAVE_A, UNAUTHENTICATED, { status: 401 });

        yield* fillAndSave(dashboard);

        expect(dashboard.browser.location.assign).toHaveBeenCalledWith(
          `/auth?callbackUrl=${encodeURIComponent(TEAM_A_ROUTE)}`,
        );
        yield* dashboard.play
          .expect(saveButton)
          .toHaveAttribute("aria-disabled", "true");
      }),
    );
  });

  it("AC-026 保存の応答の session の印が最初の応答と違うと、document を読み直す", async () => {
    const api = stubApi(ME);
    api.replyTo(GET_ME, ME, markedAs("company_a u_1"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        api.replyTo(GET_TEAM_A, TEAM_A_PAGE, markedAs("company_a u_1"));
        yield* dashboard.enter(TEAM_A_ROUTE);
        const { location } = dashboard.browser;
        expect(location.reload).not.toHaveBeenCalled();
        api.replyTo(PUT_SAVE_A, SAVED, markedAs("company_b u_1"));

        yield* fillAndSave(dashboard);

        expect(location.reload).toHaveBeenCalledOnce();
        yield* dashboard.play
          .expect(saveButton)
          .toHaveAttribute("aria-disabled", "true");
      }),
    );
  });
});

describe("チームを替えた時と、離れて戻った時", () => {
  const expectNothingOfTeamA = ({ play }: OpenedDashboard) =>
    Effect.gen(function* () {
      yield* play
        .expect(Locator.inside(main, Locator.text("開発")))
        .toBeAbsent();
      yield* play
        .expect(Locator.inside(main, Locator.text(DESIGN.name)))
        .toBeAbsent();
    });

  const saveHeld = (dashboard: OpenedDashboard, api: Api) =>
    Effect.gen(function* () {
      api.hold(PUT_SAVE_A);
      yield* fillAndSave(dashboard);
      expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);
    });

  it("AC-019 A の保存の応答を待つ間に B へ移ると、B の応答を待つ間も届いた後も A の見出しと星取表を描かず、B の保存の button は有効である", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        api.hold(GET_TEAM_B);

        yield* enter(TEAM_B_ROUTE);
        expect(api.getCountOf(TEAM_B_PATH)).toBe(1);

        yield* expectNothingOfTeamA(dashboard);
        yield* play.expect(tables).toHaveCount(0);
        api.release(GET_TEAM_B, 0, TEAM_B_PAGE);
        yield* settle;
        yield* play.expect(pageHeading).toHaveText("営業");
        yield* expectNothingOfTeamA(dashboard);
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", false);
        yield* play.expect(alerts).toHaveCount(0);
        api.release(PUT_SAVE_A, 0, SAVED);
        yield* settle;
      }),
    );
  });

  it("AC-020 A の保存が B の表示中に失敗しても、B に alert を描かない", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        yield* moveToTeamB(dashboard, api);

        api.release(PUT_SAVE_A, 0, NOT_ASSIGNED, { status: 403 });
        yield* settle;

        yield* play.expect(pageHeading).toHaveText("営業");
        yield* play.expect(alerts).toHaveCount(0);
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", false);
      }),
    );
  });

  it("AC-021 A の保存が B の表示中に成功すると、A に戻った時、取り直しの応答を待つ間も自分の行に保存した値を描く", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        yield* moveToTeamB(dashboard, api);
        api.release(PUT_SAVE_A, 0, SAVED);
        yield* settle;
        api.hold(GET_TEAM_A);

        yield* enter(TEAM_A_ROUTE);
        expect(api.getCountOf(TEAM_A_PATH)).toBe(2);

        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(myRow).toHaveText(/◎/);
        yield* play.expect(myRow).toHaveText(/学/);
        api.release(
          GET_TEAM_A,
          0,
          withTeam(TEAM_A_PAGE, {
            levels: [
              ...TEAM_A_PAGE.team.levels.filter(
                ({ userId }) => userId !== ME.userId,
              ),
              ...SAVED_ENTRIES.map((entry) => ({
                ...entry,
                userId: ME.userId,
              })),
            ],
          }),
        );
        yield* settle;
      }),
    );
  });

  it("AC-022 A の保存の応答を待つ間に離れて A に戻ると、保存の button は無効のままで、もう一度送信しても保存は 1 回のままである", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        yield* moveToTeamB(dashboard, api);

        yield* enter(TEAM_A_ROUTE);
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(saveButton).toHaveAttribute("aria-disabled", "true");
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("3");
        yield* play.expect(wantsToLearnOf(BUILD.name)).toBeChecked();
        yield* play.submit(myLevelsForm);
        api.release(PUT_SAVE_A, 0, SAVED);
        yield* settle;

        expect(api.sentTo(PUT_SAVE_A)).toHaveLength(1);
      }),
    );
  });

  it("AC-023 A の保存の応答を待つ間に離れ、離れている間に保存が失敗すると、A に戻った時に自分の行は保存の前の値を描く", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        yield* moveToTeamB(dashboard, api);
        api.release(PUT_SAVE_A, 0, NOT_ASSIGNED, { status: 403 });
        yield* settle;

        yield* enter(TEAM_A_ROUTE);

        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(myRow).toHaveText(/○/);
        yield* play.expect(myRow).toHaveText(/^[^◎学]*$/);
      }),
    );
  });

  it("保存の応答を待つ間に離れて戻った後に失敗すると、記入した値だけが残り、選んでいないレベルは未記入のままで、学びたいを外して保存しても送らない", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter, settle } = dashboard;
        yield* saveHeld(dashboard, api);
        yield* moveToTeamB(dashboard, api);
        yield* enter(TEAM_A_ROUTE);
        api.release(PUT_SAVE_A, 0, NOT_ASSIGNED, { status: 403 });
        yield* settle;

        yield* play.expect(alerts).toHaveCount(1);
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("3");
        yield* play.expect(levelSelectOf(BUILD.name)).toHaveValue("");
        yield* play.expect(wantsToLearnOf(BUILD.name)).toBeChecked();

        api.replyTo(PUT_SAVE_A, SAVED);
        yield* play.click(wantsToLearnOf(BUILD.name));
        yield* play.submit(myLevelsForm);

        expect(api.sentTo(PUT_SAVE_A).at(-1)).toEqual({
          levels: [{ skillId: DESIGN.id, level: 3, wantsToLearn: false }],
        });
      }),
    );
  });

  it("AC-024 保存の失敗を見た後に別のチームへ移って戻ると、alert は無く、select と checkbox は保存した値である", async () => {
    await withTeamA((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter } = dashboard;
        api.replyTo(PUT_SAVE_A, NOT_ASSIGNED, { status: 403 });
        yield* fillAndSave(dashboard);
        yield* play.expect(alerts).toHaveCount(1);
        yield* moveToTeamB(dashboard, api);

        yield* enter(TEAM_A_ROUTE);

        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(alerts).toHaveCount(0);
        yield* play.expect(levelSelectOf(DESIGN.name)).toHaveValue("2");
        yield* play.expect(wantsToLearnOf(BUILD.name)).toBeChecked(false);
      }),
    );
  });
});
