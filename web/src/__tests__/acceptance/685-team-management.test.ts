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
  TEAM_PATH,
  TEAM_ROUTE,
  TEAMS_PATH,
  TEAMS_ROUTE,
} from "../../app/__tests__/stubbed-api";

const TEAM_B_PATH = `/api/teams/${OTHER_TEAM_ID}`;
const TEAM_B_ROUTE = `/dashboard/teams/${OTHER_TEAM_ID}`;
const SKILLS_PATH = `${TEAM_PATH}/skills`;
const skillPathOf = (skillId: string) => `/api/skills/${skillId}`;
const assignmentPathOf = (userId: string) =>
  `${TEAM_PATH}/assignments/${userId}`;

const GET_ME = `GET ${ME_PATH}`;
const GET_TEAMS = `GET ${TEAMS_PATH}`;
const POST_TEAM = `POST ${TEAMS_PATH}`;
const GET_TEAM = `GET ${TEAM_PATH}`;
const GET_TEAM_B = `GET ${TEAM_B_PATH}`;
const PATCH_TEAM = `PATCH ${TEAM_PATH}`;
const DELETE_TEAM = `DELETE ${TEAM_PATH}`;
const POST_SKILL = `POST ${SKILLS_PATH}`;
const PUT_MY_LEVELS = `PUT ${TEAM_PATH}/my-levels`;

const MEMBER = { ...MANAGER, canManage: false };
const COLLEAGUE = { userId: "u_3", name: "鈴木 一郎" };
const CANDIDATE = { userId: "u_4", name: "田中 三郎" };
const OTHER_CANDIDATE = { userId: "u_5", name: "佐藤 四郎" };
const DEPARTED_ID = "u_departed";

const DESIGN = { id: "00000000-0000-4000-8000-000000000a01", name: "設計" };
const BUILD = { id: "00000000-0000-4000-8000-000000000a02", name: "実装" };
const TESTING = { id: "00000000-0000-4000-8000-000000000a03", name: "テスト" };

const TEAM_A_PAGE = {
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [DESIGN, BUILD],
    assignedUserIds: [COLLEAGUE.userId, MANAGER.userId],
    levels: [
      {
        userId: MANAGER.userId,
        skillId: DESIGN.id,
        level: 2,
        wantsToLearn: false,
      },
    ],
  },
  members: [
    { userId: MANAGER.userId, name: MANAGER.name },
    COLLEAGUE,
    CANDIDATE,
    OTHER_CANDIDATE,
  ],
};

type TeamPage = typeof TEAM_A_PAGE;

const TEAM_B_PAGE = {
  team: {
    id: OTHER_TEAM_ID,
    name: "営業",
    skills: [{ id: "00000000-0000-4000-8000-000000000b01", name: "接客" }],
    assignedUserIds: [MANAGER.userId],
    levels: [],
  },
  members: [{ userId: MANAGER.userId, name: MANAGER.name }],
};

const withTeam = (
  team: Partial<TeamPage["team"]>,
  members: TeamPage["members"] = TEAM_A_PAGE.members,
) => ({ team: { ...TEAM_A_PAGE.team, ...team }, members });

const DONE = {};
const UNAUTHENTICATED = { _tag: "Unauthenticated" };
const DUPLICATE_NAME = { _tag: "DuplicateName" };
const NOT_COMPANY_MEMBER = { _tag: "NotCompanyMember" };
const TEAM_NOT_FOUND = { _tag: "TeamNotFound", teamId: TEAM_ID };
const FAILED = { status: 500 };

const DESTRUCTIVE_CLASS_OF_REACT =
  "shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive";
const FIELD_CLASS_OF_REACT = "w-full max-w-xs rounded-md border-input text-sm";

afterEach(() => {
  vi.unstubAllGlobals();
});

const nth = (locator: Locator.Locator, index: number) =>
  Locator.make(`${locator.description} #${index}`, (root) =>
    locator.all(root).slice(index, index + 1),
  );

const withClasses = (locator: Locator.Locator, classNames: string) =>
  classNames
    .split(" ")
    .reduce(
      (found, name) => Locator.and(found, Locator.className(name)),
      locator,
    );

const pageHeading = HtmlLocator.role("heading", { level: 1 });
const sectionHeading = (name: string) =>
  HtmlLocator.role("heading", { name, level: 2 });
const nameListItems = Locator.inside(
  Locator.and(Locator.tag("ul"), Locator.className("border-t")),
  Locator.tag("li"),
);
const nameListItem = (index: number) => nth(nameListItems, index);
const columnHeaders = Locator.inside(Locator.tag("thead"), Locator.tag("th"));
const rowHeaders = Locator.inside(Locator.tag("tbody"), Locator.tag("th"));
const matrixRows = Locator.inside(Locator.tag("tbody"), Locator.tag("tr"));
const myRow = nth(matrixRows, 0);
const alerts = HtmlLocator.role("alert");
const buttonNamed = (name: string | RegExp) =>
  HtmlLocator.role("button", { name });
const skillNameInput = HtmlLocator.label("スキル名");
const teamNameInput = HtmlLocator.role("textbox", { name: "チーム名" });
const assigneeSelect = HtmlLocator.label("割り当てるメンバー");
const assigneeOptions = Locator.inside(assigneeSelect, Locator.tag("option"));
const designLevelSelect = HtmlLocator.label(`${DESIGN.name} のレベル`);
const addSkillButton = buttonNamed("スキルを足す");
const assignButton = buttonNamed("割り当てる");
const renameButton = buttonNamed("名前を変える");
const deleteTeamButton = buttonNamed("チームを削除");
const saveButton = buttonNamed("保存");
const removeSkillButton = (skillName: string) =>
  buttonNamed(`${skillName} を削除`);
const unassignButton = (name: string) => buttonNamed(`${name} を外す`);
const teamLinkInMain = (route: string) =>
  Locator.inside(HtmlLocator.role("main"), Locator.attr("href", route));
const MANAGEMENT_BUTTON_NAMES: ReadonlyArray<string | RegExp> = [
  /を削除$/,
  /を外す$/,
  "スキルを足す",
  "割り当てる",
  "名前を変える",
  "チームを削除",
];
const MANAGEMENT_BUTTONS = [
  removeSkillButton(DESIGN.name),
  unassignButton(COLLEAGUE.name),
  addSkillButton,
  assignButton,
  renameButton,
  deleteTeamButton,
];

const removeSkillConfirmation = (skillName: string) =>
  `スキル「${skillName}」を削除します。このスキルに記入したレベルも消え、元に戻せません。`;
const unassignConfirmation = (name: string) =>
  `${name} をこのチームから外します。このチームに記入したレベルも消え、元に戻せません。`;
const deleteTeamConfirmation = (teamName: string) =>
  `「${teamName}」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。`;

type Api = ReturnType<typeof stubApi>;

type Body<E> = (
  dashboard: OpenedDashboard,
  api: Api,
) => Effect.Effect<void, E, Scope.Scope | TestHost.TestHost>;

const openTeam = <E>(
  body: Body<E>,
  {
    me = MANAGER,
    page = TEAM_A_PAGE,
  }: Readonly<{ me?: typeof MANAGER; page?: unknown }> = {},
) => {
  const api = stubApi(me);
  api.replyTo(GET_TEAM, page);
  return withDashboardAt(TEAM_ROUTE, (dashboard) => body(dashboard, api));
};

const recordedWrites = () => {
  const send = globalThis.fetch;
  const writes: string[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      const { pathname } = new URL(
        input instanceof Request ? input.url : input,
      );
      writes.push(`${method} ${pathname}`);
    }
    return send(input, init);
  });
  return writes;
};

const textOfElement = (
  { play }: OpenedDashboard,
  locator: Locator.Locator,
): string => Locator.textOf(play.root.get(locator));

const expectDisabled = ({ play }: OpenedDashboard, button: Locator.Locator) =>
  play.expect(button).toHaveAttribute("aria-disabled", "true");

const expectEnabled = ({ play }: OpenedDashboard, button: Locator.Locator) =>
  play
    .expect(button)
    .toHaveAttribute("aria-disabled", false)
    .pipe(Effect.andThen(play.expect(button).toBeDisabled(false)));

const rename = ({ play }: OpenedDashboard, name: string) =>
  play
    .type(teamNameInput, name)
    .pipe(Effect.andThen(play.submit(teamNameInput)));

const addSkill = ({ play }: OpenedDashboard, name: string) =>
  play
    .type(skillNameInput, name)
    .pipe(Effect.andThen(play.submit(skillNameInput)));

const release = (
  { settle }: OpenedDashboard,
  api: Api,
  request: string,
  body: unknown,
  init?: ResponseInit,
) => {
  api.release(request, 0, body, init);
  return settle;
};

const reloadedByAddingSkill = (
  dashboard: OpenedDashboard,
  api: Api,
  reloadedPage: unknown,
) => {
  api.replyTo(POST_SKILL, DONE);
  api.replyTo(GET_TEAM, reloadedPage);
  return addSkill(dashboard, TESTING.name);
};

describe("一覧の表示と、管理の部品の有無", () => {
  it("AC-001 管理者でないメンバーには、スキルの section にスキルの名前をスキルの順に、割り当てたメンバーの section に名前をメンバー一覧の順に描く", () =>
    openTeam(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(sectionHeading("スキル")).toExist();
          yield* play.expect(Locator.text("星取表の列になります")).toExist();
          yield* play.expect(sectionHeading("割り当てたメンバー")).toExist();
          yield* play.expect(Locator.text("星取表の行になります")).toExist();
          yield* play.expect(nameListItems).toHaveCount(4);
          yield* play.expect(nameListItem(0)).toHaveText(DESIGN.name);
          yield* play.expect(nameListItem(1)).toHaveText(BUILD.name);
          yield* play.expect(nameListItem(2)).toHaveText(MANAGER.name);
          yield* play.expect(nameListItem(3)).toHaveText(COLLEAGUE.name);
        }),
      { me: MEMBER },
    ));

  it("AC-002 管理者でないメンバーには、管理の入力・select・見出し・button を描かない", () =>
    openTeam(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(sectionHeading("スキル")).toExist();
          yield* play.expect(Locator.text(DEPARTED_ID)).toBeAbsent();
          yield* play.expect(skillNameInput).toBeAbsent();
          yield* play.expect(teamNameInput).toBeAbsent();
          yield* play.expect(assigneeSelect).toBeAbsent();
          yield* play.expect(sectionHeading("チーム名")).toBeAbsent();
          for (const name of MANAGEMENT_BUTTON_NAMES) {
            yield* play.expect(buttonNamed(name)).toHaveCount(0);
          }
        }),
      {
        me: MEMBER,
        page: withTeam({
          assignedUserIds: [COLLEAGUE.userId, MANAGER.userId, DEPARTED_ID],
        }),
      },
    ));

  it.each([
    ["スキルが無い", { skills: [] }, "スキルがありません"],
    [
      "割り当てたメンバーが居ない",
      { assignedUserIds: [] },
      "割り当てたメンバーがいません",
    ],
  ])("AC-003 %s と、その旨を描く", (_, team, message) =>
    openTeam(({ play }) => play.expect(Locator.text(message)).toExist(), {
      me: MEMBER,
      page: withTeam(team),
    }),
  );

  it("AC-004 管理者には、スキルの行ごとに「<名前> を削除」、割り当てたメンバーの行ごとに「<名前> を外す」の button を今と同じ class で描く", () =>
    openTeam(({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(buttonNamed(/^.+ を削除$/)).toHaveCount(2);
        yield* play.expect(removeSkillButton(DESIGN.name)).toHaveText("削除");
        yield* play.expect(removeSkillButton(BUILD.name)).toHaveText("削除");
        yield* play.expect(buttonNamed(/^.+ を外す$/)).toHaveCount(2);
        yield* play.expect(unassignButton(MANAGER.name)).toHaveText("外す");
        yield* play.expect(unassignButton(COLLEAGUE.name)).toHaveText("外す");
        yield* play
          .expect(
            withClasses(
              removeSkillButton(DESIGN.name),
              DESTRUCTIVE_CLASS_OF_REACT,
            ),
          )
          .toHaveCount(1);
        yield* play
          .expect(
            withClasses(
              unassignButton(COLLEAGUE.name),
              DESTRUCTIVE_CLASS_OF_REACT,
            ),
          )
          .toHaveCount(1);
      }),
    ));

  it("AC-005 管理者には、スキル名の入力と「スキルを足す」、チーム名の section の入力と「名前を変える」、削除の説明と「チームを削除」を描く", () =>
    openTeam(({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(skillNameInput).toHaveValue("");
        yield* play.expect(skillNameInput).toHaveAttribute("required");
        yield* play
          .expect(withClasses(skillNameInput, FIELD_CLASS_OF_REACT))
          .toHaveCount(1);
        yield* play.expect(addSkillButton).toHaveAttribute("type", "submit");
        yield* play.expect(sectionHeading("チーム名")).toExist();
        yield* play.expect(teamNameInput).toHaveValue("開発");
        yield* play.expect(teamNameInput).toHaveAttribute("required");
        yield* play
          .expect(withClasses(teamNameInput, FIELD_CLASS_OF_REACT))
          .toHaveCount(1);
        yield* play.expect(renameButton).toHaveAttribute("type", "submit");
        yield* play
          .expect(
            Locator.text(
              "チームを削除すると、スキル・割り当て・記入したレベルも消えます",
            ),
          )
          .toExist();
        yield* play.expect(deleteTeamButton).toExist();
        yield* play
          .expect(withClasses(deleteTeamButton, DESTRUCTIVE_CLASS_OF_REACT))
          .toHaveCount(1);
      }),
    ));

  it("AC-006 割り当てるメンバーの select は、割り当てていない人だけを空の選択肢なしで並べ、先頭を選んでいる", () =>
    openTeam(({ play }) =>
      Effect.gen(function* () {
        yield* play
          .expect(withClasses(assigneeSelect, FIELD_CLASS_OF_REACT))
          .toHaveCount(1);
        yield* play.expect(assignButton).toHaveAttribute("type", "submit");
        yield* play.expect(assigneeOptions).toHaveCount(2);
        yield* play.expect(nth(assigneeOptions, 0)).toHaveText(CANDIDATE.name);
        yield* play
          .expect(nth(assigneeOptions, 0))
          .toHaveAttribute("value", CANDIDATE.userId);
        yield* play
          .expect(nth(assigneeOptions, 1))
          .toHaveText(OTHER_CANDIDATE.name);
        yield* play
          .expect(nth(assigneeOptions, 1))
          .toHaveAttribute("value", OTHER_CANDIDATE.userId);
        yield* play.expect(assigneeSelect).toHaveValue(CANDIDATE.userId);
      }),
    ));

  it("AC-007 割り当てていない事業所のメンバーが居なければ、select も「割り当てる」も描かない", () =>
    openTeam(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(sectionHeading("割り当てたメンバー")).toExist();
          yield* play.expect(unassignButton(COLLEAGUE.name)).toExist();
          yield* play.expect(assigneeSelect).toBeAbsent();
          yield* play.expect(assignButton).toBeAbsent();
        }),
      {
        page: withTeam({}, [
          { userId: MANAGER.userId, name: MANAGER.name },
          COLLEAGUE,
        ]),
      },
    ));

  it("AC-008 事業所にいない人の割り当ては、管理者にだけ見出しと id と「<id> を外す」を描き、無ければ見出しを描かない", async () => {
    const departed = withTeam({
      assignedUserIds: [COLLEAGUE.userId, MANAGER.userId, DEPARTED_ID],
    });
    const departedHeading = HtmlLocator.role("heading", {
      name: "事業所にいない人の割り当て",
    });

    await openTeam(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(departedHeading).toExist();
          yield* play.expect(Locator.text(DEPARTED_ID)).toExist();
          yield* play.expect(unassignButton(DEPARTED_ID)).toExist();
        }),
      { page: departed },
    );
    await openTeam(
      ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(departedHeading).toBeAbsent();
          yield* play.expect(Locator.text(DEPARTED_ID)).toBeAbsent();
        }),
      { me: MEMBER, page: departed },
    );
    await openTeam(({ play }) => play.expect(departedHeading).toBeAbsent());
  });
});

describe("名前の変更", () => {
  it("AC-010 名前を変えると PATCH を 1 回送り、成功するとチームを取り直し、見出しと入力は応答の名前になる", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PATCH_TEAM, DONE);
        api.replyTo(GET_TEAM, withTeam({ name: "新しい名前" }));

        yield* rename(dashboard, "  新しい名前  ");

        expect(api.sentTo(PATCH_TEAM)).toEqual([{ name: "  新しい名前  " }]);
        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(pageHeading).toHaveText("新しい名前");
        yield* play.expect(teamNameInput).toHaveValue("新しい名前");
      }),
    ));

  it("AC-011 名前の変更が成功して取り直しを待つ間、「名前を変える」は無効で、入力は記入した値である", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(PATCH_TEAM, DONE);
        api.hold(GET_TEAM);

        yield* rename(dashboard, "  新しい名前  ");

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* expectDisabled(dashboard, renameButton);
        yield* dashboard.play
          .expect(teamNameInput)
          .toHaveValue("  新しい名前  ");
        yield* release(
          dashboard,
          api,
          GET_TEAM,
          withTeam({ name: "新しい名前" }),
        );
      }),
    ));

  it("AC-012 名前の変更が DuplicateName で失敗すると、alert を描き、見出しは前の名前、入力は記入した値のままである", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PATCH_TEAM, DUPLICATE_NAME, { status: 409 });

        yield* rename(dashboard, "営業");

        yield* play.expect(alerts).toHaveCount(1);
        yield* play.expect(alerts).toHaveText("同じ名前がすでにあります");
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(teamNameInput).toHaveValue("営業");
      }),
    ));

  it("AC-013 名前の変更が契約の外の失敗で終わると、alert に「名前を変えられませんでした」を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(PATCH_TEAM, {}, FAILED);

        yield* rename(dashboard, "営業");

        yield* dashboard.play
          .expect(alerts)
          .toHaveText("名前を変えられませんでした");
      }),
    ));

  it("AC-014 名前を変えた後に一覧へ移ると、一覧の取り直しを待つ間、変える前の名前を描かない", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAM, TEAM_A_PAGE);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* dashboard.enter(TEAM_ROUTE);
        api.replyTo(PATCH_TEAM, DONE);
        api.replyTo(GET_TEAM, withTeam({ name: "新しい名前" }));
        yield* rename(dashboard, "新しい名前");
        api.hold(GET_TEAMS);

        yield* dashboard.enter(TEAMS_ROUTE);

        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        yield* dashboard.play.expect(teamLinkInMain(TEAM_ROUTE)).toHaveCount(0);
        yield* release(dashboard, api, GET_TEAMS, {
          teams: [{ id: TEAM_ID, name: "新しい名前" }],
        });
      }),
    );
  });
});

describe("スキルの追加と削除", () => {
  it("AC-015 スキルを足すと POST を 1 回送り、成功すると入力は空になり、取り直すと一覧と星取表の列に出る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(POST_SKILL, DONE);
        api.hold(GET_TEAM);

        yield* addSkill(dashboard, TESTING.name);

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        expect(api.sentTo(POST_SKILL)).toEqual([{ name: TESTING.name }]);
        yield* play.expect(skillNameInput).toHaveValue("");
        yield* release(
          dashboard,
          api,
          GET_TEAM,
          withTeam({ skills: [DESIGN, BUILD, TESTING] }),
        );
        yield* play
          .expect(nameListItem(2))
          .toHaveText(new RegExp(TESTING.name));
        yield* play.expect(removeSkillButton(TESTING.name)).toExist();
        yield* play.expect(nth(columnHeaders, 3)).toHaveText(TESTING.name);
      }),
    ));

  it("AC-016 スキルの追加が DuplicateName で失敗すると、alert を描き、入力は記入した値のままである", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(POST_SKILL, DUPLICATE_NAME, { status: 409 });

        yield* addSkill(dashboard, DESIGN.name);

        yield* play.expect(alerts).toHaveText("同じ名前がすでにあります");
        yield* play.expect(skillNameInput).toHaveValue(DESIGN.name);
      }),
    ));

  it("AC-017 「<スキル名> を削除」は確認を出し、取り消すと要求を送らず、一覧は変わらない", () =>
    openTeam((dashboard) =>
      Effect.gen(function* () {
        const { play, browser } = dashboard;
        const writes = recordedWrites();
        browser.confirm.mockReturnValueOnce(false);

        yield* play.click(removeSkillButton(DESIGN.name));

        expect(browser.confirm.mock.calls).toEqual([
          [removeSkillConfirmation(DESIGN.name)],
        ]);
        expect(writes).toEqual([]);
        yield* expectEnabled(dashboard, removeSkillButton(DESIGN.name));
        yield* play.expect(alerts).toHaveCount(0);
      }),
    ));

  it("AC-018 スキルの削除を確認すると DELETE を 1 回送り、成功して取り直すと一覧から消す", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const remove = `DELETE ${skillPathOf(DESIGN.id)}`;
        api.replyTo(remove, DONE);
        api.replyTo(GET_TEAM, withTeam({ skills: [BUILD], levels: [] }));

        yield* play.click(removeSkillButton(DESIGN.name));

        expect(api.sentTo(remove)).toHaveLength(1);
        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(removeSkillButton(DESIGN.name)).toBeAbsent();
        yield* play.expect(removeSkillButton(BUILD.name)).toExist();
      }),
    ));

  it("AC-019 スキルの削除が契約の外の失敗で終わると、alert に「スキルを削除できませんでした」を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(`DELETE ${skillPathOf(DESIGN.id)}`, {}, FAILED);

        yield* play.click(removeSkillButton(DESIGN.name));

        yield* play.expect(alerts).toHaveText("スキルを削除できませんでした");
      }),
    ));
});

describe("割り当てと外すこと", () => {
  it("AC-020 選んだ人を割り当てると PUT を 1 回送り、取り直すと一覧と星取表の行に出て、候補から消える", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const assign = `PUT ${assignmentPathOf(OTHER_CANDIDATE.userId)}`;
        api.replyTo(assign, DONE);
        api.replyTo(
          GET_TEAM,
          withTeam({
            assignedUserIds: [
              COLLEAGUE.userId,
              MANAGER.userId,
              OTHER_CANDIDATE.userId,
            ],
          }),
        );

        yield* play.change(assigneeSelect, OTHER_CANDIDATE.userId);
        yield* play.submit(assigneeSelect);

        expect(api.sentTo(assign)).toHaveLength(1);
        yield* play.expect(unassignButton(OTHER_CANDIDATE.name)).toExist();
        yield* play.expect(rowHeaders).toHaveCount(3);
        yield* play.expect(nth(rowHeaders, 2)).toHaveText(OTHER_CANDIDATE.name);
        yield* play.expect(assigneeOptions).toHaveCount(1);
        yield* play.expect(assigneeSelect).toHaveValue(CANDIDATE.userId);
      }),
    ));

  it("AC-020 選ばずに「割り当てる」を押すと、先頭の候補で送る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const writes = recordedWrites();
        api.replyTo(`PUT ${assignmentPathOf(CANDIDATE.userId)}`, DONE);

        yield* dashboard.play.click(assignButton);

        expect(writes).toEqual([`PUT ${assignmentPathOf(CANDIDATE.userId)}`]);
      }),
    ));

  it("AC-021 割り当てが NotCompanyMember で失敗すると、alert に「事業所のメンバーではありません」を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(
          `PUT ${assignmentPathOf(CANDIDATE.userId)}`,
          { ...NOT_COMPANY_MEMBER, userId: CANDIDATE.userId },
          { status: 422 },
        );

        yield* play.submit(assigneeSelect);

        yield* play.expect(alerts).toHaveText("事業所のメンバーではありません");
      }),
    ));

  it("AC-022 「<名前> を外す」は確認を出し、取り消すと送らず、確認すると DELETE を 1 回送り、取り直すと一覧から消す", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play, browser } = dashboard;
        const writes = recordedWrites();
        const unassign = `DELETE ${assignmentPathOf(COLLEAGUE.userId)}`;
        browser.confirm.mockReturnValueOnce(false);
        api.replyTo(unassign, DONE);
        api.replyTo(GET_TEAM, withTeam({ assignedUserIds: [MANAGER.userId] }));

        yield* play.click(unassignButton(COLLEAGUE.name));

        expect(writes).toEqual([]);

        yield* play.click(unassignButton(COLLEAGUE.name));

        expect(browser.confirm.mock.calls).toEqual([
          [unassignConfirmation(COLLEAGUE.name)],
          [unassignConfirmation(COLLEAGUE.name)],
        ]);
        expect(api.sentTo(unassign)).toHaveLength(1);
        yield* play.expect(unassignButton(COLLEAGUE.name)).toBeAbsent();
        yield* play.expect(unassignButton(MANAGER.name)).toExist();
      }),
    ));

  it("AC-023 外すことが契約の外の失敗で終わると、alert に「外せませんでした」を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(`DELETE ${assignmentPathOf(COLLEAGUE.userId)}`, {}, FAILED);

        yield* play.click(unassignButton(COLLEAGUE.name));

        yield* play.expect(alerts).toHaveText("外せませんでした");
      }),
    ));
});

describe("チームの削除", () => {
  it("AC-024 「チームを削除」は確認を出し、取り消すと要求を送らず、見出しはそのままである", () =>
    openTeam((dashboard) =>
      Effect.gen(function* () {
        const { play, browser, history } = dashboard;
        const writes = recordedWrites();
        browser.confirm.mockReturnValueOnce(false);

        yield* play.click(deleteTeamButton);

        expect(browser.confirm.mock.calls).toEqual([
          [deleteTeamConfirmation("開発")],
        ]);
        expect(writes).toEqual([]);
        expect(history.entries()).toEqual([TEAM_ROUTE]);
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* expectEnabled(dashboard, deleteTeamButton);
      }),
    ));

  it("AC-025 削除を確認すると DELETE を 1 回送り、成功すると一覧へ history に積んで移り、取り直しを待つ間は消す前の一覧を描かない", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, {
      teams: [
        { id: TEAM_ID, name: "開発" },
        { id: OTHER_TEAM_ID, name: "営業" },
      ],
    });
    api.replyTo(GET_TEAM, TEAM_A_PAGE);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, history } = dashboard;
        yield* dashboard.enter(TEAM_ROUTE);
        api.replyTo(DELETE_TEAM, DONE);
        api.hold(GET_TEAMS);

        yield* play.click(deleteTeamButton);

        expect(api.sentTo(DELETE_TEAM)).toHaveLength(1);
        expect(history.entries()).toEqual([
          TEAMS_ROUTE,
          TEAM_ROUTE,
          TEAMS_ROUTE,
        ]);
        expect(api.getCountOf(TEAMS_PATH)).toBe(2);
        yield* play.expect(teamLinkInMain(TEAM_ROUTE)).toHaveCount(0);
        yield* play.expect(teamLinkInMain(TEAM_B_ROUTE)).toHaveCount(0);
        yield* release(dashboard, api, GET_TEAMS, {
          teams: [{ id: OTHER_TEAM_ID, name: "営業" }],
        });
        yield* play.expect(teamLinkInMain(TEAM_ROUTE)).toHaveCount(0);
        yield* play.expect(teamLinkInMain(TEAM_B_ROUTE)).toHaveCount(1);
      }),
    );
  });

  it("AC-026 削除した後にそのチームへ入ると取得を送り、TeamNotFound なら「チームが見つかりません」を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(DELETE_TEAM, DONE);
        api.replyTo(GET_TEAMS, { teams: [] });
        yield* play.click(deleteTeamButton);
        api.replyTo(GET_TEAM, TEAM_NOT_FOUND, { status: 404 });

        yield* dashboard.enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(Locator.text("チームが見つかりません")).toExist();
        yield* play.expect(pageHeading).toBeAbsent();
      }),
    ));

  it("AC-027 削除が契約の外の失敗で終わると alert を描き、もう一度押して確認を取り消しても alert は残り、要求は送らない", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play, browser } = dashboard;
        api.replyTo(DELETE_TEAM, {}, FAILED);
        yield* play.click(deleteTeamButton);
        yield* play.expect(alerts).toHaveText("チームを削除できませんでした");
        browser.confirm.mockReturnValueOnce(false);

        yield* play.click(deleteTeamButton);

        expect(browser.confirm).toHaveBeenCalledTimes(2);
        expect(api.sentTo(DELETE_TEAM)).toHaveLength(1);
        yield* play.expect(alerts).toHaveCount(1);
        yield* play.expect(alerts).toHaveText("チームを削除できませんでした");
        yield* expectEnabled(dashboard, deleteTeamButton);
      }),
    ));
});

describe("送信中と取り直しの間", () => {
  it.each([
    {
      form: "名前",
      request: PATCH_TEAM,
      button: renameButton,
      send: (dashboard: OpenedDashboard) => rename(dashboard, "新しい名前"),
      field: teamNameInput,
    },
    {
      form: "スキル",
      request: POST_SKILL,
      button: addSkillButton,
      send: (dashboard: OpenedDashboard) => addSkill(dashboard, TESTING.name),
      field: skillNameInput,
    },
    {
      form: "割り当て",
      request: `PUT ${assignmentPathOf(CANDIDATE.userId)}`,
      button: assignButton,
      send: ({ play }: OpenedDashboard) => play.submit(assigneeSelect),
      field: assigneeSelect,
    },
  ])(
    "AC-028 $form の応答を待つ間にもう一度送信しても、要求は 1 回のままで、button は無効である",
    ({ request, button, send, field }) =>
      openTeam((dashboard, api) =>
        Effect.gen(function* () {
          api.hold(request);
          yield* send(dashboard);
          expect(api.sentTo(request)).toHaveLength(1);

          yield* dashboard.play.submit(field);

          expect(api.sentTo(request)).toHaveLength(1);
          yield* expectDisabled(dashboard, button);
          yield* release(dashboard, api, request, {}, FAILED);
          expect(api.sentTo(request)).toHaveLength(1);
        }),
      ),
  );

  it.each([
    {
      operation: "スキルの削除",
      request: `DELETE ${skillPathOf(DESIGN.id)}`,
      button: removeSkillButton(DESIGN.name),
    },
    {
      operation: "外すこと",
      request: `DELETE ${assignmentPathOf(COLLEAGUE.userId)}`,
      button: unassignButton(COLLEAGUE.name),
    },
    {
      operation: "チームの削除",
      request: DELETE_TEAM,
      button: deleteTeamButton,
    },
  ])(
    "AC-029 $operation の応答を待つ間は同じ button が無効で押せず、確認も要求も 1 回のままである",
    ({ request, button }) =>
      openTeam((dashboard, api) =>
        Effect.gen(function* () {
          const { play, browser } = dashboard;
          api.hold(request);
          yield* play.click(button);
          expect(api.sentTo(request)).toHaveLength(1);

          yield* expectDisabled(dashboard, button);
          yield* play.click(button);
          yield* play.expectIgnored();

          expect(browser.confirm).toHaveBeenCalledTimes(1);
          expect(api.sentTo(request)).toHaveLength(1);
          yield* release(dashboard, api, request, {}, FAILED);
          expect(api.sentTo(request)).toHaveLength(1);
        }),
      ),
  );

  it("AC-030 管理の更新が成功して取り直しを待つ間、管理の button は無効で、form を送信しても要求を送らず、届くと有効に戻る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const writes = recordedWrites();
        api.replyTo(POST_SKILL, DONE);
        api.hold(GET_TEAM);
        yield* addSkill(dashboard, TESTING.name);
        expect(api.getCountOf(TEAM_PATH)).toBe(2);

        for (const button of MANAGEMENT_BUTTONS) {
          yield* expectDisabled(dashboard, button);
        }
        yield* play.type(skillNameInput, TESTING.name);
        yield* play.submit(skillNameInput);
        yield* play.expectIgnored();
        yield* play.submit(assigneeSelect);
        yield* play.expectIgnored();
        yield* play.type(teamNameInput, "新しい名前");
        yield* play.submit(teamNameInput);
        yield* play.expectIgnored();
        expect(writes).toHaveLength(1);

        yield* release(
          dashboard,
          api,
          GET_TEAM,
          withTeam({ skills: [DESIGN, BUILD, TESTING] }),
        );
        expect(writes).toHaveLength(1);
        for (const button of MANAGEMENT_BUTTONS) {
          yield* expectEnabled(dashboard, button);
        }
      }),
    ));

  it("AC-031 スキルの追加の応答を待つ間も、「名前を変える」「割り当てる」「保存」は有効である", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        api.hold(POST_SKILL);

        yield* addSkill(dashboard, TESTING.name);

        expect(api.sentTo(POST_SKILL)).toHaveLength(1);
        yield* expectDisabled(dashboard, addSkillButton);
        yield* expectEnabled(dashboard, renameButton);
        yield* expectEnabled(dashboard, assignButton);
        yield* expectEnabled(dashboard, saveButton);
        yield* release(dashboard, api, POST_SKILL, {}, FAILED);
      }),
    ));

  it("AC-032 保存が失敗した後、スキルの追加の応答を待つ間、星取表の自分の行は保存の前の値を描く", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.replyTo(PUT_MY_LEVELS, {}, FAILED);
        yield* play.change(designLevelSelect, "3");
        yield* play.submit(designLevelSelect);
        api.hold(POST_SKILL);

        yield* addSkill(dashboard, TESTING.name);

        expect(api.sentTo(POST_SKILL)).toHaveLength(1);
        yield* play.expect(nth(rowHeaders, 0)).toHaveText(MANAGER.name);
        expect(textOfElement(dashboard, myRow)).toContain("○");
        expect(textOfElement(dashboard, myRow)).not.toContain("◎");
        yield* release(dashboard, api, POST_SKILL, {}, FAILED);
      }),
    ));

  it("AC-033 A の名前の変更の応答を待つ間に B へ移って A に戻ると、「名前を変える」は無効のままで、もう一度送っても 1 回のままである", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter } = dashboard;
        api.hold(PATCH_TEAM);
        yield* rename(dashboard, "新しい名前");
        expect(api.sentTo(PATCH_TEAM)).toHaveLength(1);
        api.replyTo(GET_TEAM_B, TEAM_B_PAGE);
        yield* enter(TEAM_B_ROUTE);
        yield* play.expect(pageHeading).toHaveText("営業");

        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(pageHeading).toHaveText("開発");
        yield* play.expect(teamNameInput).toHaveValue("新しい名前");
        yield* expectDisabled(dashboard, renameButton);
        yield* play.submit(teamNameInput);
        expect(api.sentTo(PATCH_TEAM)).toHaveLength(1);
        yield* release(dashboard, api, PATCH_TEAM, {}, FAILED);
        expect(api.sentTo(PATCH_TEAM)).toHaveLength(1);
      }),
    ));

  it("AC-034 A のスキルの追加の応答を待つ間に B へ移ると、B の「スキルを足す」は有効で、B のスキル名の入力は空である", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        api.hold(POST_SKILL);
        yield* addSkill(dashboard, TESTING.name);
        expect(api.sentTo(POST_SKILL)).toHaveLength(1);
        api.replyTo(GET_TEAM_B, TEAM_B_PAGE);

        yield* dashboard.enter(TEAM_B_ROUTE);

        yield* play.expect(pageHeading).toHaveText("営業");
        yield* expectEnabled(dashboard, addSkillButton);
        yield* play.expect(skillNameInput).toHaveValue("");
        yield* release(dashboard, api, POST_SKILL, {}, FAILED);
      }),
    ));

  it("AC-035 管理の更新の応答が 401 だと /auth へ document ごと移り、session の印が違うと document を読み直す", async () => {
    await openTeam((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(POST_SKILL, UNAUTHENTICATED, { status: 401 });

        yield* addSkill(dashboard, TESTING.name);

        expect(dashboard.browser.location.assign).toHaveBeenCalledWith(
          `/auth?callbackUrl=${encodeURIComponent(TEAM_ROUTE)}`,
        );
      }),
    );

    const api = stubApi();
    api.replyTo(GET_ME, MANAGER, markedAs("company_a u_1"));
    api.replyTo(GET_TEAM, TEAM_A_PAGE, markedAs("company_a u_1"));
    await withDashboardAt(TEAM_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        api.replyTo(PATCH_TEAM, DONE, markedAs("company_b u_1"));

        yield* rename(dashboard, "新しい名前");

        expect(dashboard.browser.location.reload).toHaveBeenCalledOnce();
      }),
    );
  });
});

describe("チームの一覧の page と試験", () => {
  it("AC-036 チームの一覧の page の作成の form は、必須のチーム名の入力と「チームを作る」を描き、失敗の alert を出す", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, { teams: [] });
    api.replyTo(POST_TEAM, DUPLICATE_NAME, { status: 409 });

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(teamNameInput).toHaveAttribute("required");
        yield* play
          .expect(withClasses(teamNameInput, FIELD_CLASS_OF_REACT))
          .toHaveCount(1);
        yield* play
          .expect(buttonNamed("チームを作る"))
          .toHaveAttribute("type", "submit");

        yield* play.type(teamNameInput, "開発");
        yield* play.submit(teamNameInput);

        yield* play.expect(alerts).toHaveText("同じ名前がすでにあります");
      }),
    );
  });
});

describe("チームの管理", () => {
  it("名前を書くと、書いた時のチームの名前と組で下書きに入れる", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play.type(teamNameInput, "営業");
        yield* play.expect(teamNameInput).toHaveValue("営業");

        yield* reloadedByAddingSkill(
          dashboard,
          api,
          withTeam({ skills: [DESIGN, BUILD, TESTING] }),
        );

        yield* play.expect(removeSkillButton(TESTING.name)).toExist();
        yield* play.expect(teamNameInput).toHaveValue("営業");
      }),
    ));

  it("名前の下書きは、書いた時のチームの名前が今の名前と違えば使わない", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play.type(teamNameInput, "営業");

        yield* reloadedByAddingSkill(
          dashboard,
          api,
          withTeam({ name: "新しい名前" }),
        );

        yield* play.expect(teamNameInput).toHaveValue("新しい名前");
        api.replyTo(PATCH_TEAM, DONE);
        yield* play.submit(teamNameInput);
        expect(api.sentTo(PATCH_TEAM)).toEqual([{ name: "新しい名前" }]);
      }),
    ));

  it.each([
    {
      operation: "名前の変更",
      request: PATCH_TEAM,
      sentBody: { name: "営業" },
      button: renameButton,
      start: (dashboard: OpenedDashboard) => rename(dashboard, "営業"),
    },
    {
      operation: "スキルの追加",
      request: POST_SKILL,
      sentBody: { name: TESTING.name },
      button: addSkillButton,
      start: (dashboard: OpenedDashboard) => addSkill(dashboard, TESTING.name),
    },
    {
      operation: "割り当て",
      request: `PUT ${assignmentPathOf(OTHER_CANDIDATE.userId)}`,
      sentBody: undefined,
      button: assignButton,
      start: ({ play }: OpenedDashboard) =>
        play
          .change(assigneeSelect, OTHER_CANDIDATE.userId)
          .pipe(Effect.andThen(play.submit(assigneeSelect))),
    },
    {
      operation: "スキルの削除",
      request: `DELETE ${skillPathOf(DESIGN.id)}`,
      sentBody: undefined,
      button: removeSkillButton(DESIGN.name),
      start: ({ play }: OpenedDashboard) =>
        play.click(removeSkillButton(DESIGN.name)),
    },
    {
      operation: "外すこと",
      request: `DELETE ${assignmentPathOf(COLLEAGUE.userId)}`,
      sentBody: undefined,
      button: unassignButton(COLLEAGUE.name),
      start: ({ play }: OpenedDashboard) =>
        play.click(unassignButton(COLLEAGUE.name)),
    },
    {
      operation: "チームの削除",
      request: DELETE_TEAM,
      sentBody: undefined,
      button: deleteTeamButton,
      start: ({ play }: OpenedDashboard) => play.click(deleteTeamButton),
    },
  ])(
    "$operation を始めると、その更新だけが送信中になり、送信した時の下書きで更新の Command を出す",
    ({ request, sentBody, button, start }) =>
      openTeam((dashboard, api) =>
        Effect.gen(function* () {
          const writes = recordedWrites();
          api.hold(request);

          yield* start(dashboard);

          expect(writes).toEqual([request]);
          expect(api.sentTo(request)).toEqual([sentBody]);
          yield* expectDisabled(dashboard, button);
          for (const other of [...MANAGEMENT_BUTTONS, saveButton]) {
            if (other.description !== button.description) {
              yield* expectEnabled(dashboard, other);
            }
          }
          yield* release(dashboard, api, request, {}, FAILED);
        }),
      ),
  );

  it("送信中にもう一度始めても、更新は 1 回だけ走る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const writes = recordedWrites();
        api.hold(POST_SKILL);
        yield* addSkill(dashboard, TESTING.name);

        yield* dashboard.play.submit(skillNameInput);

        expect(writes).toEqual([POST_SKILL]);
        yield* release(dashboard, api, POST_SKILL, {}, FAILED);
        expect(writes).toEqual([POST_SKILL]);
      }),
    ));

  it("スキルの追加が成功すると、スキル名の下書きを空にし、変えたチームを application に渡す", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;

        yield* reloadedByAddingSkill(
          dashboard,
          api,
          withTeam({ skills: [DESIGN, BUILD, TESTING] }),
        );

        expect(api.getCountOf(TEAM_PATH)).toBe(2);
        yield* play.expect(skillNameInput).toHaveValue("");
        yield* play.expect(removeSkillButton(TESTING.name)).toExist();
        yield* expectEnabled(dashboard, addSkillButton);
      }),
    ));

  it("スキルの追加が失敗すると、スキル名の下書きを残す", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        api.replyTo(POST_SKILL, DUPLICATE_NAME, { status: 409 });

        yield* addSkill(dashboard, "設計");

        yield* dashboard.play.expect(skillNameInput).toHaveValue("設計");
        expect(api.getCountOf(TEAM_PATH)).toBe(1);
      }),
    ));

  it("確認を取り消すと、送信の前の失敗の文言に戻し、application には何も渡さない", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play, browser } = dashboard;
        const writes = recordedWrites();
        api.replyTo(`DELETE ${skillPathOf(DESIGN.id)}`, {}, FAILED);
        yield* play.click(removeSkillButton(DESIGN.name));
        browser.confirm.mockReturnValueOnce(false);

        yield* play.click(removeSkillButton(DESIGN.name));

        yield* play.expect(alerts).toHaveText("スキルを削除できませんでした");
        yield* expectEnabled(dashboard, removeSkillButton(DESIGN.name));
        expect(writes).toHaveLength(1);
        expect(api.getCountOf(TEAM_PATH)).toBe(1);
      }),
    ));

  it("割り当ての下書きが候補に無ければ、先頭の候補を出して送る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const assign = `PUT ${assignmentPathOf(CANDIDATE.userId)}`;
        yield* play.change(assigneeSelect, OTHER_CANDIDATE.userId);

        yield* reloadedByAddingSkill(
          dashboard,
          api,
          withTeam({
            assignedUserIds: [
              COLLEAGUE.userId,
              MANAGER.userId,
              OTHER_CANDIDATE.userId,
            ],
          }),
        );

        yield* play.expect(assigneeSelect).toHaveValue(CANDIDATE.userId);
        api.replyTo(assign, DONE);
        yield* play.submit(assigneeSelect);
        expect(api.sentTo(assign)).toHaveLength(1);
      }),
    ));
});

describe("割り当ての下書き", () => {
  it("候補に在る下書きを送り、成功すると下書きを消す", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const writes = recordedWrites();
        const assign = `PUT ${assignmentPathOf(OTHER_CANDIDATE.userId)}`;
        api.replyTo(assign, DONE);
        yield* play.change(assigneeSelect, OTHER_CANDIDATE.userId);
        yield* play.expect(assigneeSelect).toHaveValue(OTHER_CANDIDATE.userId);

        yield* play.submit(assigneeSelect);

        expect(writes).toEqual([assign]);
        yield* play.expect(assigneeSelect).toHaveValue(CANDIDATE.userId);
      }),
    ));

  it("応答を待つ間に離れて戻り、失敗した後に送り直しても、選んだ人を送る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play, enter } = dashboard;
        const assign = `PUT ${assignmentPathOf(OTHER_CANDIDATE.userId)}`;
        api.hold(assign);
        yield* play.change(assigneeSelect, OTHER_CANDIDATE.userId);
        yield* play.submit(assigneeSelect);

        yield* enter(TEAMS_ROUTE);
        yield* enter(TEAM_ROUTE);
        yield* play.expect(assigneeSelect).toHaveValue(OTHER_CANDIDATE.userId);
        yield* release(dashboard, api, assign, {}, FAILED);
        yield* play.expect(assigneeSelect).toHaveValue(OTHER_CANDIDATE.userId);
        yield* play.submit(assigneeSelect);

        expect(api.sentTo(assign)).toHaveLength(2);
      }),
    ));

  it("候補に無い下書きは使わず、先頭の候補を送る", () =>
    openTeam((dashboard, api) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        const assign = `PUT ${assignmentPathOf(CANDIDATE.userId)}`;
        yield* play.change(assigneeSelect, OTHER_CANDIDATE.userId);
        yield* reloadedByAddingSkill(
          dashboard,
          api,
          withTeam({}, [
            { userId: MANAGER.userId, name: MANAGER.name },
            COLLEAGUE,
            CANDIDATE,
          ]),
        );
        api.replyTo(assign, DONE);

        yield* play.submit(assigneeSelect);

        expect(api.sentTo(assign)).toHaveLength(1);
        expect(
          api.sentTo(`PUT ${assignmentPathOf(OTHER_CANDIDATE.userId)}`),
        ).toEqual([]);
      }),
    ));
});
