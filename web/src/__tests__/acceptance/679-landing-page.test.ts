import { Effect } from "effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  withPublicAppAt,
  YEAR_AT_START,
} from "../../app/__tests__/opened-public-application";

const SERVICES_OF_REACT_LANDING = [
  { title: "癒し", description: "忙しい現代人にやすらぎを。" },
  { title: "収入アップ", description: "フリーランスで年収1000万円。" },
  { title: "斧投げ", description: "物理的にマサカリを投げよう。" },
];

const textsAt = (locator: Locator.Locator) =>
  withPublicAppAt("/", ({ root }) =>
    Effect.sync(() => root.all(locator).map(Locator.textOf)),
  );

const hrefsAt = (name: string) =>
  withPublicAppAt("/", ({ root }) =>
    Effect.sync(() =>
      root
        .all(HtmlLocator.role("link", { name }))
        .map(({ attrs }) => attrs?.["href"]),
    ),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("#679 LP の page と application public の /", () => {
  it("AC-001 application public で / を開くと、今の LP と同じ文面が出る", async () => {
    expect(await textsAt(HtmlLocator.role("heading"))).toEqual([
      "心安らかなソリューション",
      "Taimei でできること",
      ...SERVICES_OF_REACT_LANDING.map(({ title }) => title),
    ]);
    expect(await textsAt(Locator.tag("span"))).toEqual(
      expect.arrayContaining(["1", "2", "3"]),
    );
    expect(await textsAt(Locator.tag("p"))).toEqual([
      "それが Taimei",
      "全人類待望のサービスです",
      ...SERVICES_OF_REACT_LANDING.map(({ description }) => description),
      expect.stringContaining("Taimei All rights reserved."),
    ]);
    expect(
      await withPublicAppAt("/", ({ root }) =>
        Effect.sync(() =>
          root
            .all(HtmlLocator.role("img"))
            .map(({ attrs }) => [attrs?.["alt"], attrs?.["src"]]),
        ),
      ),
    ).toEqual([
      ["myservicelogo", "/icons/my-service-logo.png"],
      ["ヒーローイメージ", "/icons/hero-image.webp"],
    ]);
  });

  it("AC-002 application public で / を開いて起動の処理が済むと、footer にその時の年の著作権の表示が出る", async () => {
    expect(
      await textsAt(Locator.inside(Locator.tag("footer"), Locator.tag("p"))),
    ).toEqual([`© ${YEAR_AT_START} Taimei All rights reserved.`]);
  });

  it("AC-003 / の画面の link は、今の LP と同じ行き先を指す", async () => {
    expect(await hrefsAt("myservicelogo")).toEqual(["/"]);
    expect(await hrefsAt("ログイン")).toEqual(["/auth"]);
    expect(await hrefsAt("Taimei を試す")).toEqual(["/auth"]);
    expect(await hrefsAt("詳細を見る")).toEqual([
      "/service/1",
      "/service/2",
      "/service/3",
    ]);
    expect(await hrefsAt("プライバシーポリシー")).toEqual(["/privacy"]);
  });

  it("AC-004 / の画面でメニューの button を押すと、/auth を指すログインがもう 1 つ出る", async () => {
    const hrefs = await withPublicAppAt("/", ({ play, root }) =>
      play
        .click(HtmlLocator.role("button", { name: "メニュー" }))
        .pipe(
          Effect.map(() =>
            root
              .all(HtmlLocator.role("link", { name: "ログイン" }))
              .map(({ attrs }) => attrs?.["href"]),
          ),
        ),
    );

    expect(hrefs).toEqual(["/auth", "/auth"]);
  });

  it("AC-005 application public で / を開くと LP が出て、title は Taimei", async () => {
    expect(await withPublicAppAt("/", (app) => Effect.sync(app.title))).toBe(
      "Taimei",
    );
    expect(await textsAt(HtmlLocator.role("heading", { level: 1 }))).toEqual([
      "心安らかなソリューション",
    ]);
  });

  it("AC-008 application public を / で開いて起動の処理を流しても、通信しない", async () => {
    const fetchCalls: unknown[][] = [];
    vi.stubGlobal("fetch", (...args: unknown[]) => {
      fetchCalls.push(args);
      return Promise.reject(new Error("LP は通信しない"));
    });

    await withPublicAppAt("/", () => Effect.void);

    expect(fetchCalls).toEqual([]);
  });
});
