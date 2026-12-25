import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withDashboardAt } from "../../app/__tests__/opened-dashboard";
import {
  MANAGER,
  ME_PATH,
  MEMBERS_PATH,
  MEMBERS_ROUTE,
  stubApi,
  TEAM_ROUTE,
  TEAMS_PATH,
  TEAMS_ROUTE,
} from "../../app/__tests__/stubbed-api";

const GET_ME = `GET ${ME_PATH}`;

const BRAND_LINK_CLASS_OF_REACT = "text-lg font-bold text-brand";
const SETTINGS_LINK_CLASS_OF_REACT =
  "text-muted-foreground underline-offset-4 hover:underline";
const PRIVACY_LINK_CLASS_OF_REACT =
  "text-xs text-muted-foreground underline underline-offset-4";

afterEach(() => {
  vi.unstubAllGlobals();
});

const link = (name: string) => HtmlLocator.role("link", { name });
const links = HtmlLocator.role("link");
const headings = HtmlLocator.role("heading");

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
          yield* play.expect(link(current)).toHaveAttributes({
            class: "hover:text-foreground text-foreground",
            "aria-current": "page",
          });
          yield* play.expect(link(other)).toHaveAttributes({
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

describe("link の hover での先読み", () => {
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
