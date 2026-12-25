import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OpenedDashboard,
  withDashboardAt,
} from "../../app/__tests__/opened-dashboard";
import {
  CREATED_TEAM_ID,
  MANAGER,
  ME_PATH,
  MEMBER,
  MEMBERS_PATH,
  MEMBERS_ROUTE,
  markedAs,
  OTHER_TEAM_ID,
  stubApi,
  TEAM_PATH,
  TEAM_ROUTE,
  TEAMS_PATH,
  TEAMS_ROUTE,
  teamsNamed,
} from "../../app/__tests__/stubbed-api";

const GET_ME = `GET ${ME_PATH}`;
const GET_TEAMS = `GET ${TEAMS_PATH}`;
const POST_TEAM = `POST ${TEAMS_PATH}`;
const CREATED_TEAM_ROUTE = `/dashboard/teams/${CREATED_TEAM_ID}`;

const DUPLICATE_NAME = { _tag: "DuplicateName" };

const TEAM_LINK_CLASS_OF_REACT =
  "block px-6 py-4 text-sm font-medium hover:bg-muted/50";

const BRAND_LINK_CLASS_OF_REACT = "text-lg font-bold text-brand";
const SETTINGS_LINK_CLASS_OF_REACT =
  "text-muted-foreground underline-offset-4 hover:underline";
const PRIVACY_LINK_CLASS_OF_REACT =
  "text-xs text-muted-foreground underline underline-offset-4";

afterEach(() => {
  vi.unstubAllGlobals();
});

const link = (name: string) => HtmlLocator.role("link", { name });
const navLink = (name: string) =>
  Locator.inside(Locator.tag("nav"), link(name));
const links = HtmlLocator.role("link");
const headings = HtmlLocator.role("heading");
const teamsHeading = HtmlLocator.role("heading", { name: "チーム" });
const teamList = HtmlLocator.role("list");
const nameInput = HtmlLocator.role("textbox", { name: "チーム名" });
const createButton = HtmlLocator.role("button", { name: "チームを作る" });
const alert = HtmlLocator.role("alert");

describe("dashboard の枠", () => {
  it("AC-001 自分の応答が届くまで、nav の link も footer の link も見出しも描かない", async () => {
    const api = stubApi();
    api.hold(GET_ME);

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        expect(api.getPaths()).toEqual([ME_PATH, TEAMS_PATH]);
        yield* play.expect(links).toBeAbsent();
        yield* play.expect(headings).toBeAbsent();
      }),
    );
  });

  it("AC-002 自分の取得が失敗すると、「画面を読み込めませんでした」を描き、nav の link を描かない", async () => {
    stubApi().replyTo(GET_ME, {}, { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, ({ play, text }) =>
      Effect.gen(function* () {
        expect(text()).toBe("画面を読み込めませんでした");
        yield* play.expect(links).toBeAbsent();
      }),
    );
  });

  it("AC-003 自分の応答が届くと、Taimei の link、nav のチームとメンバーの link、自分の名前を描く", async () => {
    stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, text }) =>
      Effect.gen(function* () {
        yield* play.expect(link("Taimei")).toHaveAttributes({
          href: TEAMS_ROUTE,
          class: BRAND_LINK_CLASS_OF_REACT,
        });
        yield* play.expect(link("チーム")).toHaveAttribute("href", TEAMS_ROUTE);
        yield* play
          .expect(link("メンバー"))
          .toHaveAttribute("href", MEMBERS_ROUTE);
        expect(text()).toContain(MANAGER.name);
      }),
    );
  });

  it("AC-004 設定の link は、/auth/account を新しいタブで開き、rel と今と同じ class を持つ", async () => {
    stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      play.expect(link("設定")).toHaveAttributes({
        href: "/auth/account",
        target: "_blank",
        rel: "noopener noreferrer",
        class: SETTINGS_LINK_CLASS_OF_REACT,
      }),
    );
  });

  it("AC-005 footer のプライバシーポリシーの link は、/privacy を指し、今と同じ class を持つ", async () => {
    stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      play.expect(link("プライバシーポリシー")).toHaveAttributes({
        href: "/privacy",
        class: PRIVACY_LINK_CLASS_OF_REACT,
      }),
    );
  });

  it.each([
    [TEAMS_ROUTE, "チーム", "メンバー"],
    [TEAM_ROUTE, "チーム", "メンバー"],
    [MEMBERS_ROUTE, "メンバー", "チーム"],
  ])(
    "AC-007 %s では、nav の %s の link が text-foreground を持ち、%s の link が text-muted-foreground を持つ",
    async (route, current, other) => {
      stubApi();

      await withDashboardAt(route, ({ play }) =>
        Effect.gen(function* () {
          yield* play.expect(navLink(current)).toHaveAttributes({
            class: "hover:text-foreground text-foreground",
            "aria-current": "page",
          });
          yield* play.expect(navLink(other)).toHaveAttributes({
            class: "hover:text-foreground text-muted-foreground",
            "aria-current": false,
          });
        }),
      );
    },
  );

  it("AC-008 title は、自分を待つ間も Taimei である", async () => {
    stubApi().hold(GET_ME);

    await withDashboardAt(TEAMS_ROUTE, ({ title }) =>
      Effect.sync(() => {
        expect(title()).toBe("Taimei");
      }),
    );
  });

  it("AC-008 title は、自分の取得が失敗した時も Taimei である", async () => {
    stubApi().replyTo(GET_ME, {}, { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, ({ title }) =>
      Effect.sync(() => {
        expect(title()).toBe("Taimei");
      }),
    );
  });

  it.each([TEAMS_ROUTE, MEMBERS_ROUTE])(
    "AC-008 title は、%s でも Taimei である",
    async (route) => {
      stubApi();

      await withDashboardAt(route, ({ title }) =>
        Effect.sync(() => {
          expect(title()).toBe("Taimei");
        }),
      );
    },
  );

  it("見つからない path では、枠の中に Not Found を描く", async () => {
    stubApi();

    await withDashboardAt("/dashboard/no-such-page", ({ play }) =>
      play.expect(HtmlLocator.role("main")).toHaveText("Not Found"),
    );
  });
});

describe("チームの一覧", () => {
  it("AC-009 一覧の応答を待つ間、見出しのチームと、読み込み中であることを伝える status を描く", async () => {
    stubApi().hold(GET_TEAMS);

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(teamsHeading).toHaveCount(1);
        yield* play
          .expect(HtmlLocator.role("status"))
          .toHaveText("読み込み中…");
      }),
    );
  });

  it("AC-010 一覧の応答が届くと、説明の文と、チームごとの名前の link を応答の順に描く", async () => {
    stubApi().replyTo(GET_TEAMS, teamsNamed("開発", "営業"));

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(teamsHeading).toHaveCount(1);
        yield* play
          .expect(
            Locator.text(
              "チームを開くと、星取表を見て自分のレベルを記入できます",
            ),
          )
          .toHaveCount(1);
        yield* play.expect(teamList).toHaveText("開発営業");
        yield* play.expect(link("開発")).toHaveAttributes({
          href: TEAM_ROUTE,
          class: TEAM_LINK_CLASS_OF_REACT,
        });
        yield* play
          .expect(link("営業"))
          .toHaveAttribute("href", `/dashboard/teams/${OTHER_TEAM_ID}`);
      }),
    );
  });

  it.each([
    [
      "AC-011 一覧が空で、自分が管理者なら、チームを作る案内を描く",
      MANAGER,
      "まだチームがありません。チームを作ると、スキルを足してメンバーを割り当てられます",
    ],
    [
      "AC-012 一覧が空で、自分が管理者でなければ、割り当てを頼む案内を描く",
      MEMBER,
      "まだどのチームにも割り当てられていません。管理者に割り当てを頼んでください",
    ],
  ])("%s", async (_, me, guidance) => {
    stubApi(me).replyTo(GET_TEAMS, teamsNamed());

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      play.expect(Locator.text(guidance)).toHaveCount(1),
    );
  });

  it("AC-013 一覧の取得が失敗すると、見出しのチームと「チームを取得できませんでした」を描き、作成の form を描かない", async () => {
    stubApi().replyTo(GET_TEAMS, {}, { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(teamsHeading).toHaveCount(1);
        yield* play
          .expect(Locator.text("チームを取得できませんでした"))
          .toHaveCount(1);
        yield* play.expect(nameInput).toBeAbsent();
        yield* play.expect(createButton).toBeAbsent();
      }),
    );
  });
});

describe("チームの作成", () => {
  const submitName = ({ play }: OpenedDashboard, name: string) =>
    play.type(nameInput, name).pipe(Effect.andThen(play.submit(nameInput)));

  const returnToHeldTeams = (
    api: ReturnType<typeof stubApi>,
    { enter }: OpenedDashboard,
  ) =>
    Effect.gen(function* () {
      yield* enter(MEMBERS_ROUTE);
      const getsBefore = api.getCountOf(TEAMS_PATH);
      api.hold(GET_TEAMS);
      yield* enter(TEAMS_ROUTE);
      expect(api.getCountOf(TEAMS_PATH)).toBe(getsBefore + 1);
    });

  it("AC-014 自分が管理者なら、チーム名の必須の input と、submit の button「チームを作る」を描く", async () => {
    stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play
          .expect(nameInput)
          .toHaveAttributes({ required: "", placeholder: "チーム名" });
        yield* play.expect(createButton).toHaveAttribute("type", "submit");
      }),
    );
  });

  it("AC-015 自分が管理者でなければ、チーム名の input も「チームを作る」の button も描かない", async () => {
    stubApi(MEMBER);

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        yield* play.expect(link("開発")).toHaveCount(1);
        yield* play.expect(nameInput).toBeAbsent();
        yield* play.expect(createButton).toBeAbsent();
      }),
    );
  });

  it("AC-016 名前を入れて送信すると、その名前の作成を 1 回送り、成功すると、応答の id のチームの画面へ document を読み直さずに移る", async () => {
    const api = stubApi();
    api.replyTo(POST_TEAM, { id: CREATED_TEAM_ID });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "新しいチーム");

        expect(api.sentTo(POST_TEAM)).toEqual([{ name: "新しいチーム" }]);
        expect(dashboard.history.entries()).toEqual([
          TEAMS_ROUTE,
          CREATED_TEAM_ROUTE,
        ]);
        expect(dashboard.history.loaded()).toEqual([]);
      }),
    );
  });

  it("AC-017 作成が成功した後に一覧へ入ると、取り直しの応答が届くまで前の一覧を描かず、届くと新しい一覧を描く", async () => {
    const api = stubApi();
    api.replyTo(POST_TEAM, { id: CREATED_TEAM_ID });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, settle } = dashboard;
        yield* submitName(dashboard, "営業");
        yield* returnToHeldTeams(api, dashboard);

        yield* play.expect(teamList).toBeAbsent();

        api.release(GET_TEAMS, 0, teamsNamed("開発", "営業"));
        yield* settle;

        yield* play.expect(teamList).toHaveText("開発営業");
        yield* play.expect(nameInput).toHaveValue("");
      }),
    );
  });

  it("AC-018 作成の応答を待つ間、「チームを作る」の button は無効である", async () => {
    const api = stubApi();
    api.hold(POST_TEAM);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play } = dashboard;
        yield* play
          .expect(createButton)
          .toHaveAttribute("aria-disabled", false);

        yield* submitName(dashboard, "新しいチーム");

        yield* play
          .expect(createButton)
          .toHaveAttribute("aria-disabled", "true");
      }),
    );
  });

  it("AC-019 作成の応答を待つ間にもう一度送信しても、作成の要求は 1 回のままである", async () => {
    const api = stubApi();
    api.hold(POST_TEAM);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "新しいチーム");
        yield* dashboard.play.submit(nameInput);

        expect(api.sentTo(POST_TEAM)).toEqual([{ name: "新しいチーム" }]);
      }),
    );
  });

  it("AC-020 同じ名前のチームが在って作成が失敗すると、alert に「同じ名前がすでにあります」を描き、画面は移らない", async () => {
    const api = stubApi();
    api.replyTo(POST_TEAM, DUPLICATE_NAME, { status: 409 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "開発");

        yield* dashboard.play
          .expect(alert)
          .toHaveText("同じ名前がすでにあります");
        yield* dashboard.play.expect(nameInput).toHaveValue("開発");
        expect(dashboard.history.entries()).toEqual([TEAMS_ROUTE]);
      }),
    );
  });

  it("AC-021 作成が契約の外の失敗で終わると、alert に「チームを作れませんでした」を描く", async () => {
    stubApi().replyTo(POST_TEAM, {}, { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "新しいチーム");

        yield* dashboard.play
          .expect(alert)
          .toHaveText("チームを作れませんでした");
      }),
    );
  });

  it("AC-022 作成が失敗した後に一覧へ入り直すと、取り直しの応答を待たずに前の一覧を描く", async () => {
    const api = stubApi();
    api.replyTo(POST_TEAM, DUPLICATE_NAME, { status: 409 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "開発");
        yield* returnToHeldTeams(api, dashboard);

        yield* dashboard.play.expect(teamList).toHaveText("開発");
      }),
    );
  });

  it("AC-023 失敗の後にもう一度送信して成功すると、alert が消える", async () => {
    const api = stubApi();
    api.replyTo(POST_TEAM, DUPLICATE_NAME, { status: 409 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "開発");
        yield* dashboard.play.expect(alert).toHaveCount(1);
        api.replyTo(POST_TEAM, { id: CREATED_TEAM_ID });

        yield* submitName(dashboard, "営業");

        expect(api.sentTo(POST_TEAM)).toEqual([
          { name: "開発" },
          { name: "営業" },
        ]);
        yield* dashboard.play.expect(alert).toBeAbsent();
      }),
    );
  });

  it("AC-024 作成の応答が 401 だと、今の path を callbackUrl にした /auth へ document ごと移る", async () => {
    stubApi().replyTo(POST_TEAM, { _tag: "Unauthenticated" }, { status: 401 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "新しいチーム");

        expect(
          dashboard.browser.location.assign,
        ).toHaveBeenCalledExactlyOnceWith(
          `/auth?callbackUrl=${encodeURIComponent(TEAMS_ROUTE)}`,
        );
        expect(dashboard.history.entries()).toEqual([TEAMS_ROUTE]);
      }),
    );
  });

  it("AC-025 作成の応答の session の印が最初の応答と違うと、document を読み直し、新しいチームの画面へは移らない", async () => {
    const api = stubApi();
    api.replyTo(GET_ME, MANAGER, markedAs("company_a u_1"));
    api.replyTo(GET_TEAMS, teamsNamed("開発"), markedAs("company_a u_1"));
    api.replyTo(POST_TEAM, { id: CREATED_TEAM_ID }, markedAs("company_b u_1"));

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { location } = dashboard.browser;
        expect(location.reload).not.toHaveBeenCalled();

        yield* submitName(dashboard, "新しいチーム");

        expect(location.reload).toHaveBeenCalledOnce();
        expect(dashboard.history.entries()).toEqual([TEAMS_ROUTE]);
      }),
    );
  });

  it("AC-028 名前を入れて作成に失敗した後、一覧を離れて戻ると、名前の input は空で、alert は無い", async () => {
    stubApi().replyTo(POST_TEAM, DUPLICATE_NAME, { status: 409 });

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, enter } = dashboard;
        yield* submitName(dashboard, "開発");
        yield* play.expect(alert).toHaveCount(1);

        yield* enter(MEMBERS_ROUTE);
        yield* enter(TEAMS_ROUTE);

        yield* play.expect(nameInput).toHaveValue("");
        yield* play.expect(alert).toBeAbsent();
      }),
    );
  });

  it("AC-029 作成の応答を待つ間に一覧を離れ、その後に成功が届いても、新しいチームの画面へ移り、次に一覧へ入ると取り直しの応答が届くまで前の一覧を描かない", async () => {
    const api = stubApi();
    api.hold(POST_TEAM);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* submitName(dashboard, "営業");
        yield* dashboard.enter(MEMBERS_ROUTE);

        api.release(POST_TEAM, 0, { id: CREATED_TEAM_ID });
        yield* dashboard.settle;

        expect(dashboard.history.entries()).toEqual([
          TEAMS_ROUTE,
          MEMBERS_ROUTE,
          CREATED_TEAM_ROUTE,
        ]);
        yield* returnToHeldTeams(api, dashboard);
        yield* dashboard.play.expect(teamList).toBeAbsent();
      }),
    );
  });

  it("作成の応答を待つ間に一覧を離れて戻ると、送った名前と無効な button を描く", async () => {
    stubApi().hold(POST_TEAM);

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        const { play, enter } = dashboard;
        yield* submitName(dashboard, "営業");
        yield* enter(MEMBERS_ROUTE);
        yield* enter(TEAMS_ROUTE);

        yield* play.expect(nameInput).toHaveValue("営業");
        yield* play
          .expect(createButton)
          .toHaveAttribute("aria-disabled", "true");
      }),
    );
  });
});

describe("link の hover での先読み", () => {
  it("AC-026 一覧のチームの link に hover すると、そのチームを 1 回取得し、続けてそのチームの route へ入っても取得は 1 回のままである", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter }) =>
      Effect.gen(function* () {
        expect(api.getCountOf(TEAM_PATH)).toBe(0);
        yield* play.fire(link("開発"), "pointerenter");
        expect(api.getCountOf(TEAM_PATH)).toBe(1);

        yield* enter(TEAM_ROUTE);

        expect(api.getCountOf(TEAM_PATH)).toBe(1);
      }),
    );
  });

  it("指で触れただけの link は、先読みしない (scroll を始めただけで取得しない)", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play }) =>
      Effect.gen(function* () {
        for (const touched of [link("開発"), link("メンバー")]) {
          yield* play.fire(touched, "pointerenter", { pointerType: "touch" });
          yield* play.expectIgnored();
        }

        expect(
          [TEAM_PATH, MEMBERS_PATH].map((path) => api.getCountOf(path)),
        ).toEqual([0, 0]);
      }),
    );
  });

  it("AC-027 nav のメンバーの link に hover すると、メンバーの一覧を 1 回取得し、続けて /dashboard/members へ入っても取得は 1 回のままである", async () => {
    const api = stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter }) =>
      Effect.gen(function* () {
        expect(api.getCountOf(MEMBERS_PATH)).toBe(0);
        yield* play.fire(link("メンバー"), "pointerenter");
        expect(api.getCountOf(MEMBERS_PATH)).toBe(1);

        yield* enter(MEMBERS_ROUTE);

        expect(api.getCountOf(MEMBERS_PATH)).toBe(1);
      }),
    );
  });
});
