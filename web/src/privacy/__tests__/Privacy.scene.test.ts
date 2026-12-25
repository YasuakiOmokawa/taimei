import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { expect, it } from "vitest";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import { privacyView } from "../pages/Privacy";

const PrivacyPage = Html.component({
  name: "PrivacyPage",
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
}).make({ init: () => null, update: {}, view: (h) => privacyView(h) });

const opened = () => runScoped(HtmlScene.make(PrivacyPage, {}));

const pageText = async () =>
  Locator.textOf((await opened()).get(HtmlLocator.role("main")));

const storageLocations = async () =>
  (await opened()).all(HtmlLocator.role("listitem")).map(Locator.textOf);

it("taimei のデータベースはシンガポールにあると書く", async () => {
  expect(await storageLocations()).toContain(
    "データベース (taimei): Neon (AWS アジア太平洋・シンガポール)",
  );
});

it("ページを最後の節まで描く", async () => {
  await runScoped(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PrivacyPage, {});
      s.expect(HtmlLocator.role("heading", { level: 1 }))
        .toHaveText("プライバシーポリシー")
        .expect(HtmlLocator.role("heading", { level: 2, name: "問い合わせ先" }))
        .toExist();
    }),
  );
});

it("もう使っていない Vercel を書かない", async () => {
  expect(await pageText()).not.toContain("Vercel");
});

it("アプリは Cloudflare で動くと書く", async () => {
  expect(await storageLocations()).toContain("アプリ: Cloudflare");
});

it("Sentry にはエラーだけを送り、入力した内容は送らないと書く", async () => {
  const locations = await storageLocations();

  expect(locations).toContain(
    "エラーの記録: Sentry (米国)。入力した内容は送らない",
  );
  expect(locations).toHaveLength(6);
});

it("消した後も復元用の履歴に残る期間は、Neon の Free の上限の 6 時間と書く", async () => {
  expect(await pageText()).toContain("消した後も 6 時間残ります");
});

it("もうしていない画面の操作の記録と性能の計測を書かない", async () => {
  const text = await pageText();

  expect(text).not.toContain("画面の操作の記録");
  expect(text).not.toContain("性能の計測");
});
