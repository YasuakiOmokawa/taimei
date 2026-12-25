import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OpenedDashboard,
  withDashboardAt,
} from "../../app/__tests__/opened-dashboard";
import {
  MEMBERS_PATH,
  MEMBERS_ROUTE,
  stubApi,
  TEAMS_ROUTE,
} from "../../app/__tests__/stubbed-api";
import { buttonVariants, cn } from "../../shared/ui/class-names";

const GET_MEMBERS = `GET ${MEMBERS_PATH}`;

const MEMBERS = {
  members: [
    { name: "山田 花子", email: "hanako@example.com", role: "OWNER" },
    { name: "佐藤 次郎", email: "jiro@example.com", role: "ADMIN" },
    { name: "鈴木 三郎", email: "saburo@example.com", role: "MEMBER" },
    { name: "田中 四郎", email: "shiro@example.com", role: "MEMBER" },
  ],
};

const SHOWN_ROWS = [
  ["山田 花子", "hanako@example.com", "オーナー"],
  ["佐藤 次郎", "jiro@example.com", "管理者"],
  ["鈴木 三郎", "saburo@example.com", "メンバー"],
  ["田中 四郎", "shiro@example.com", "メンバー"],
];

const DESCRIPTION =
  "事業所に所属している人です。チームへの割り当てはチームの画面で行います";

const COLUMN_HEADER_CLASSES_OF_REACT = [
  "px-6 py-3 font-medium",
  "py-3 font-medium",
  "px-6 py-3 font-medium",
];
const CELL_CLASSES_OF_REACT = [
  "px-6 py-4 font-medium",
  "py-4 text-muted-foreground",
  "px-6 py-4",
];

afterEach(() => {
  vi.unstubAllGlobals();
});

const membersHeading = HtmlLocator.role("heading", { name: "メンバー" });
const inviteLink = HtmlLocator.role("link", {
  name: /メンバーを招待\s*\(新しいタブで開きます\)/,
});
const navLink = (name: string) => HtmlLocator.role("link", { name });
const description = Locator.text(DESCRIPTION);
const loading = HtmlLocator.role("status");
const table = HtmlLocator.role("table");
const columnHeader = HtmlLocator.role("columnheader");
const cell = Locator.tag("td");
const paragraphInMain = Locator.inside(
  HtmlLocator.role("main"),
  Locator.tag("p"),
);

const textsOf = ({ play }: OpenedDashboard, locator: Locator.Locator) =>
  play.root.all(locator).map(Locator.textOf);

const rowsOf = (dashboard: OpenedDashboard) => {
  const cells = textsOf(dashboard, cell);
  return Array.from({ length: cells.length / 3 }, (_, row) =>
    cells.slice(row * 3, row * 3 + 3),
  );
};

const withMembersShown = (
  body: (
    dashboard: OpenedDashboard,
    api: ReturnType<typeof stubApi>,
  ) => ReturnType<OpenedDashboard["enter"]>,
  members: unknown = MEMBERS,
) => {
  const api = stubApi();
  api.replyTo(GET_MEMBERS, members);
  return withDashboardAt(MEMBERS_ROUTE, (dashboard) => body(dashboard, api));
};

describe("メンバーの一覧", () => {
  const headerIsShown = ({ play }: OpenedDashboard) =>
    Effect.gen(function* () {
      yield* play.expect(membersHeading).toHaveCount(1);
      yield* play.expect(description).toHaveCount(1);
      yield* play.expect(inviteLink).toHaveCount(1);
    });

  it("AC-001 一覧の応答を待つ間、見出し・説明・招待の link と、読み込み中であることを伝える status を描く", async () => {
    stubApi().hold(GET_MEMBERS);

    await withDashboardAt(MEMBERS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* headerIsShown(dashboard);
        yield* dashboard.play.expect(loading).toHaveText("読み込み中…");
        yield* dashboard.play.expect(table).toBeAbsent();
      }),
    );
  });

  it("AC-002 一覧の応答が届くと、列の見出しと、メンバーごとの名前・メールアドレス・役割の行を応答の順に描く", () =>
    withMembersShown((dashboard) =>
      Effect.gen(function* () {
        expect(textsOf(dashboard, columnHeader)).toEqual([
          "名前",
          "メールアドレス",
          "役割",
        ]);
        expect(rowsOf(dashboard)).toEqual(SHOWN_ROWS);
        yield* dashboard.play.expect(loading).toBeAbsent();
      }),
    ));

  it.each([
    [1, "OWNER", "オーナー"],
    [2, "ADMIN", "管理者"],
    [3, "MEMBER", "メンバー"],
  ])("AC-003 %i 行目の役割 %s を「%s」と描く", (row, _role, label) =>
    withMembersShown((dashboard) =>
      Effect.sync(() => {
        expect(rowsOf(dashboard)[row - 1]?.[2]).toBe(label);
      }),
    ),
  );

  it("AC-005 一覧が空だと、列の見出しの行だけの表を描き、案内の文言を足さない", () =>
    withMembersShown(
      (dashboard) =>
        Effect.gen(function* () {
          const { play } = dashboard;
          yield* play.expect(table).toHaveCount(1);
          yield* play.expect(columnHeader).toHaveCount(3);
          yield* play.expect(cell).toBeAbsent();
          expect(textsOf(dashboard, paragraphInMain)).toEqual([DESCRIPTION]);
          yield* play.expect(loading).toBeAbsent();
        }),
      { members: [] },
    ));

  it("AC-006 一覧の取得が失敗すると、見出し・説明・招待の link と「メンバー一覧を取得できませんでした」を描き、表を描かない", async () => {
    stubApi().replyTo(GET_MEMBERS, {}, { status: 500 });

    await withDashboardAt(MEMBERS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        yield* headerIsShown(dashboard);
        yield* dashboard.play
          .expect(Locator.text("メンバー一覧を取得できませんでした"))
          .toHaveCount(1);
        yield* dashboard.play.expect(table).toBeAbsent();
      }),
    );
  });

  it("AC-007 招待の link は、名前に「(新しいタブで開きます)」を含み、/auth/account/members を新しいタブで開き、rel を持つ", () =>
    withMembersShown(({ play }) =>
      play.expect(inviteLink).toHaveAttributes({
        href: "/auth/account/members",
        target: "_blank",
        rel: "noopener noreferrer",
      }),
    ));

  it("AC-008 見出し・card・招待の link・表・列の見出し・行の cell は、今の React の画面と同じ class を持つ", () =>
    withMembersShown(({ play }) =>
      Effect.gen(function* () {
        const { root } = play;
        const classesOf = (locator: Locator.Locator) =>
          root.all(locator).map(({ attrs }) => attrs?.class);

        expect(classesOf(membersHeading)).toEqual(["text-2xl font-semibold"]);
        expect(classesOf(inviteLink)).toEqual([
          cn(buttonVariants({ variant: "outline", size: "sm" })),
        ]);
        expect(classesOf(Locator.className("bg-card"))).toEqual([
          "rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden",
        ]);
        expect(
          classesOf(Locator.inside(Locator.className("bg-card"), table)),
        ).toEqual(["w-full whitespace-nowrap text-sm"]);
        expect(classesOf(Locator.tag("thead"))).toEqual([
          "border-b text-left text-muted-foreground",
        ]);
        expect(classesOf(Locator.tag("tbody"))).toEqual(["divide-y"]);
        expect(classesOf(columnHeader)).toEqual(COLUMN_HEADER_CLASSES_OF_REACT);
        expect(classesOf(cell).slice(0, 3)).toEqual(CELL_CLASSES_OF_REACT);
        yield* play
          .expect(Locator.and(columnHeader, Locator.attr("scope", "col")))
          .toHaveCount(3);
      }),
    ));

  it("AC-009 一覧を描いた後に離れて戻ると、裏の取り直しの応答を待つ間、前の一覧の行を描き、読み込み中の status を描かない", () =>
    withMembersShown((dashboard, api) =>
      Effect.gen(function* () {
        yield* dashboard.enter(TEAMS_ROUTE);
        api.hold(GET_MEMBERS);
        yield* dashboard.enter(MEMBERS_ROUTE);

        expect(api.getCountOf(MEMBERS_PATH)).toBe(2);
        expect(rowsOf(dashboard)).toEqual(SHOWN_ROWS);
        yield* dashboard.play.expect(loading).toBeAbsent();
      }),
    ));

  it("AC-010 一覧を描いている時、nav のメンバーの link は aria-current=page を持ち、チームの link は持たない", () =>
    withMembersShown((dashboard) =>
      Effect.gen(function* () {
        expect(rowsOf(dashboard)).toHaveLength(4);
        yield* dashboard.play
          .expect(navLink("メンバー"))
          .toHaveAttribute("aria-current", "page");
        yield* dashboard.play
          .expect(navLink("チーム"))
          .toHaveAttribute("aria-current", false);
      }),
    ));
});
