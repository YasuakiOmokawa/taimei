import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vitest";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import { LandingPage, ScrollToTop } from "../pages/Landing";

const landing = HtmlScene.make(LandingPage, {
  landingHref: "/landing-from-application",
  privacyHref: "/privacy-from-application",
  currentYear: 2026,
});

const signInLinks = HtmlLocator.role("link", { name: "ログイン" });
const menuButton = HtmlLocator.role("button", { name: "メニュー" });
const logoLink = HtmlLocator.role("link", { name: "myservicelogo" });

describe("LP の link と footer", () => {
  it("ロゴとプライバシーポリシーの link は、application が渡した行き先を指す", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.expect(logoLink)
          .toHaveAttribute("href", "/landing-from-application")
          .expect(HtmlLocator.role("link", { name: "プライバシーポリシー" }))
          .toHaveAttribute("href", "/privacy-from-application");
      }),
    );
  });

  it("application が渡した年を、最初の描画から footer に出す", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.expect(
          Locator.inside(Locator.tag("footer"), Locator.tag("p")),
        ).toHaveText("© 2026 Taimei All rights reserved.");
      }),
    );
  });

  it("document を離れる link だけが、router に横取りされない印を持つ", async () => {
    const hrefsByRel = await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.click(menuButton);
        return Map.groupBy(
          s.all(HtmlLocator.role("link")).map(({ attrs }) => ({
            href: attrs?.["href"],
            rel: attrs?.["rel"],
          })),
          ({ rel }) => rel,
        );
      }),
    );

    expect(
      [...hrefsByRel].map(([rel, links]) => [
        rel,
        links.map(({ href }) => href),
      ]),
    ).toEqual([
      [undefined, ["/landing-from-application", "/privacy-from-application"]],
      [
        "external",
        ["/auth", "/auth", "/auth", "/service/1", "/service/2", "/service/3"],
      ],
    ]);
  });
});

describe("LP のメニュー", () => {
  it("メニューの button を押すとログインがもう 1 つ出て、もう一度押すと消える", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.click(menuButton)
          .expect(signInLinks)
          .toHaveCount(2)
          .click(menuButton)
          .expect(signInLinks)
          .toHaveCount(1);
      }),
    );
  });

  it("開いたメニューのログインを押すと、メニューが閉じる", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.click(menuButton)
          .click(Locator.inside(Locator.className("border-t"), signInLinks))
          .expect(signInLinks)
          .toHaveCount(1);
      }),
    );
  });

  it("ロゴを押すと、メニューが閉じて先頭へ戻る", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* landing;
        s.click(menuButton)
          .click(logoLink)
          .expectExact(ScrollToTop)
          .expect(signInLinks)
          .toHaveCount(1)
          .resolve(ScrollToTop, undefined);
      }),
    );
  });

  it.each(["meta", "ctrl", "shift", "alt"] as const)(
    "%s を押しながらロゴを押すと (新しいタブや窓で開く操作)、今の画面のメニューも scroll も変えない",
    async (modifier) => {
      await runScoped(
        Effect.gen(function* () {
          const s = yield* landing;
          s.click(menuButton)
            .fire(logoLink, "click", { [modifier]: true })
            .expectIgnored()
            .expect(signInLinks)
            .toHaveCount(2);
        }),
      );
    },
  );
});
