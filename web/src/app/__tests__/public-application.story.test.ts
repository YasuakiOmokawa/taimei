import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CRASH_MESSAGE } from "../../shared/crash-message";
import { PublicRoute } from "../public/route";
import { withPublicAppAt } from "./opened-public-application";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("application public は URL を route に読む", () => {
  it.each([
    ["/", PublicRoute.Landing()],
    ["/privacy", PublicRoute.Privacy()],
    ["/privacy/", PublicRoute.Privacy()],
    [
      "/no-such-page",
      PublicRoute.NotFound({ params: { "*": "no-such-page" } }),
    ],
  ])("%s を開くと、その path の route になる", async (url, route) => {
    expect(await withPublicAppAt(url, (app) => Effect.sync(app.route))).toEqual(
      route,
    );
  });

  it("URL が変わると、新しい URL の route に替わる", async () => {
    expect(
      await withPublicAppAt("/no-such-page", (app) =>
        app.navigate("/privacy").pipe(Effect.map(app.route)),
      ),
    ).toEqual(PublicRoute.Privacy());
  });
});

describe("application public の LP の page", () => {
  it("LP の page の Message を page に渡し、URL が替わると開いていたメニューを閉じる", async () => {
    const signInLinks = HtmlLocator.role("link", { name: "ログイン" });

    await withPublicAppAt("/", ({ play, navigate }) =>
      Effect.gen(function* () {
        yield* play.click(HtmlLocator.role("button", { name: "メニュー" }));
        yield* play.expect(signInLinks).toHaveCount(2);
        yield* navigate("/privacy");
        yield* navigate("/");
        yield* play.expect(signInLinks).toHaveCount(1);
      }),
    );
  });

  it("LP でロゴを押すと、窓を先頭へ戻す", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("window", { scrollTo });

    await withPublicAppAt("/", ({ play }) =>
      play.click(HtmlLocator.role("link", { name: "myservicelogo" })),
    );

    expect(scrollTo.mock.calls).toEqual([[{ top: 0, behavior: "instant" }]]);
  });

  it("LP の操作の途中で落ちると、LP の代わりに、再読み込みを促す文言を alert で出す", async () => {
    vi.stubGlobal("window", {
      scrollTo: () => {
        throw new Error("scroll できない");
      },
    });

    const shown = await withPublicAppAt("/", ({ play, root }) =>
      play.click(HtmlLocator.role("link", { name: "myservicelogo" })).pipe(
        Effect.map(() => ({
          alerts: root.all(HtmlLocator.role("alert")).map(Locator.textOf),
          text: root.text(),
        })),
      ),
    );

    expect(shown).toEqual({ alerts: [CRASH_MESSAGE], text: CRASH_MESSAGE });
  });
});
