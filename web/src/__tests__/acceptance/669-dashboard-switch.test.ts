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
  MEMBERS,
  MEMBERS_PATH,
  MEMBERS_ROUTE,
  markedAs,
  stubApi,
  TEAMS_PATH,
  TEAMS_ROUTE,
  teamsNamed,
} from "../../app/__tests__/stubbed-api";

const GET_ME = `GET ${ME_PATH}`;
const GET_TEAMS = `GET ${TEAMS_PATH}`;
const GET_MEMBERS = `GET ${MEMBERS_PATH}`;

const UNAUTHENTICATED = { _tag: "Unauthenticated" };
const FIRST_MARK = markedAs("company_a u_1");
const CHANGED_MARK = markedAs("company_b u_1");

afterEach(() => {
  vi.unstubAllGlobals();
});

const link = (name: string) => HtmlLocator.role("link", { name });

const leavingCallsOf = ({ browser: { location } }: OpenedDashboard) =>
  location.assign.mock.calls.length + location.reload.mock.calls.length;

const stubApiMarked = () => {
  const api = stubApi();
  api.replyTo(GET_ME, MANAGER, FIRST_MARK);
  api.replyTo(GET_TEAMS, teamsNamed("開発"), FIRST_MARK);
  return api;
};

describe("dashboard が document を離れる時", () => {
  it("AC-003 最初の表示で自分の情報と一覧の取得がどちらも 401 を受けると、今の path と query を callbackUrl にした /auth へ document ごと 1 回だけ移り、読み直さない", async () => {
    const api = stubApi();
    api.replyTo(GET_ME, UNAUTHENTICATED, { status: 401 });
    api.replyTo(GET_TEAMS, UNAUTHENTICATED, { status: 401 });

    await withDashboardAt(`${TEAMS_ROUTE}?tab=1`, ({ browser }) =>
      Effect.sync(() => {
        expect(browser.location.assign).toHaveBeenCalledExactlyOnceWith(
          `/auth?callbackUrl=${encodeURIComponent("/dashboard/teams?tab=1")}`,
        );
        expect(browser.location.reload).not.toHaveBeenCalled();
      }),
    );
  });

  it("AC-004 別の route へ入った時の 2 つの取得の応答がどちらも最初と違う session の印を持つと、document を 1 回だけ読み直し、/auth へ移らない", async () => {
    const api = stubApiMarked();

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        expect(leavingCallsOf(dashboard)).toBe(0);
        api.replyTo(GET_ME, MANAGER, CHANGED_MARK);
        api.replyTo(GET_MEMBERS, MEMBERS, CHANGED_MARK);

        yield* dashboard.enter(MEMBERS_ROUTE);

        const { location } = dashboard.browser;
        expect(location.reload).toHaveBeenCalledExactlyOnceWith();
        expect(location.assign).not.toHaveBeenCalled();
      }),
    );
  });

  it("AC-005 別の route へ入った時の取得の一方が 401 を受け、もう一方の応答が最初と違う session の印を持つと、/auth への移動と読み直しのうち 1 つだけを 1 回行う", async () => {
    const api = stubApiMarked();

    await withDashboardAt(TEAMS_ROUTE, (dashboard) =>
      Effect.gen(function* () {
        api.replyTo(GET_ME, UNAUTHENTICATED, { status: 401 });
        api.replyTo(GET_MEMBERS, MEMBERS, CHANGED_MARK);

        yield* dashboard.enter(MEMBERS_ROUTE);

        expect(leavingCallsOf(dashboard)).toBe(1);
      }),
    );
  });
});

describe("dashboard の画面", () => {
  it("AC-006 前に見た一覧へ戻ると、取り直しの応答を待つ間は前の一覧を描き、応答の後は新しい一覧を描く", async () => {
    const api = stubApi();
    api.replyTo(GET_TEAMS, teamsNamed("前の一覧"));

    await withDashboardAt(TEAMS_ROUTE, ({ play, enter, settle }) =>
      Effect.gen(function* () {
        yield* enter(MEMBERS_ROUTE);
        api.hold(GET_TEAMS);
        yield* enter(TEAMS_ROUTE);

        yield* play.expect(link("前の一覧")).toHaveCount(1);
        yield* play.expect(HtmlLocator.role("status")).toBeAbsent();

        api.release(GET_TEAMS, 0, teamsNamed("新しい一覧"));
        yield* settle;

        yield* play.expect(link("新しい一覧")).toHaveCount(1);
        yield* play.expect(link("前の一覧")).toBeAbsent();
      }),
    );
  });

  it("AC-009 /dashboard/teams で自分の情報の取得が失敗した画面の title は Taimei である", async () => {
    const api = stubApi();
    api.replyTo(GET_ME, "Internal Server Error", { status: 500 });

    await withDashboardAt(TEAMS_ROUTE, ({ text, title }) =>
      Effect.sync(() => {
        expect(text()).toBe("画面を読み込めませんでした");
        expect(title()).toBe("Taimei");
      }),
    );
  });

  it("AC-010 /dashboard/teams の画面の title は Taimei である", async () => {
    stubApi();

    await withDashboardAt(TEAMS_ROUTE, ({ play, title }) =>
      Effect.gen(function* () {
        yield* play.expect(link("開発")).toHaveCount(1);
        expect(title()).toBe("Taimei");
      }),
    );
  });
});
