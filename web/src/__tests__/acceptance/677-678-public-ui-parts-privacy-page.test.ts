import { readFileSync } from "node:fs";
import path from "node:path";
import { Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { ArrowRight, Menu } from "lucide";
import { describe, expect, it } from "vitest";
import { withPublicAppAt } from "../../app/__tests__/opened-public-application";
import { privacyFacts } from "../../privacy/facts";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import { SERVICE_NAME, serviceLogoView } from "../../shared/ui/brand-view";
import { buttonView, externalLinkView } from "../../shared/ui/button-view";
import { iconView } from "../../shared/ui/icon-view";

const BUTTON_BASE_CLASS =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const MENU_BUTTON_CLASS_OF_REACT_LANDING = `${BUTTON_BASE_CLASS} hover:bg-accent hover:text-accent-foreground h-10 w-10 md:hidden`;
const TRY_LINK_CLASS_OF_REACT_LANDING =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-11 rounded-md text-base px-8 py-6";
const DETAIL_LINK_CLASS_OF_REACT_LANDING =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 text-primary underline-offset-4 hover:underline h-11 rounded-md px-8 mt-2";

const ICON_ATTRIBUTES_OF_REACT_LANDING = {
  xmlns: "http://www.w3.org/2000/svg",
  width: "24",
  height: "24",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
};
const ARROW_RIGHT_PATHS_OF_REACT_LANDING = ["M5 12h14", "m12 5 7 7-7 7"];

const PRIVACY_TITLE = "プライバシーポリシー";
const PRIVACY_SECTION_TITLES = [
  "預かる情報",
  "使い道",
  "見える人",
  "保存場所",
  "消す時期",
  "問い合わせ先",
];
const PRIVACY_PARAGRAPHS = [
  "認証 (taimei-auth) は、名前・メールアドレスと、所属する事業所での役割を預かります。taimei は事業所ごとに、チーム・スキル・チームへの割り当てと、各メンバーが自分について記入したレベルと学びたいを預かります。",
  "星取表と、チームとしての集計 (偏り、スキルごとの学びたいの人数) の表示だけに使います。レベルと学びたいを、人の評価・ランキング・エクスポートに使いません。人ごとの合計も作りません。",
  "星取表を見られるのは、同じ事業所の管理者 (OWNER・ADMIN) と、そのチームに割り当てられたメンバーです。レベルと学びたいを書けるのは本人だけで、管理者も他人の行を書き換えられません。ほかの事業所からは見えません。",
  `除名・退会・事業所の削除の後、1 時間ごとの処理で、taimei にあるその人・その事業所のデータを物理削除します (通常は数時間以内)。データベースの復元用の履歴には、消した後も ${privacyFacts.backupRetention}残ります。チーム・スキル・割り当てを消した時は、そこに記入したレベルと学びたいもすぐに消えます。`,
  privacyFacts.contact,
];
const PRIVACY_STORAGE_LOCATIONS = [
  `データベース (taimei): Neon (${privacyFacts.databaseRegion})`,
  `データベース (認証): Neon (${privacyFacts.authDatabaseRegion})`,
  "アプリ: Cloudflare",
  "認証: Cloudflare",
  "メールの送信: Resend",
  "エラーの記録: Sentry (米国)。入力した内容は送らない",
];

const Message = UiSchema.TaggedEnum({ ClickedMenu: {} });
type Message = typeof Message.Type;

const sceneOf = (part: (h: Html.H<Message>) => View.Element<Message>) =>
  HtmlScene.make(
    Html.component({
      name: "PartProbe",
      model: Schema.Struct({ menuClicks: Schema.Int }),
      message: Message,
    }).make({
      init: () => ({ menuClicks: 0 }),
      update: {
        ClickedMenu: ($) => $.evolve({ menuClicks: (count) => count + 1 }),
      },
      view: (h, { menuClicks }) =>
        h.div.children(
          part(h),
          h.p.children(`メニューを押した回数 ${menuClicks}`),
        ),
    }),
    {},
  );

const svgIn = (tag: string) =>
  Locator.inside(Locator.tag(tag), Locator.tag("svg"));

describe("#677 公開ページが使う UI 部品", () => {
  it("AC-001 button の部品は「Taimei を試す」を、/auth を指す link として今の LP と同じ class で描く", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* sceneOf((h) =>
          externalLinkView(h, {
            label: `${SERVICE_NAME} を試す`,
            href: "/auth",
            look: "primaryHero",
            trailingIcon: ArrowRight,
          }),
        );
        s.expect(HtmlLocator.role("link", { name: "Taimei を試す" }))
          .toHaveAttributes({
            href: "/auth",
            class: TRY_LINK_CLASS_OF_REACT_LANDING,
          })
          .expect(svgIn("a"))
          .toHaveAttribute("class", "ml-2 h-5 w-5");
      }),
    );
  });

  it("AC-002 button の部品は「詳細を見る」を、渡した行き先を指す link として今の LP と同じ class で描く", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* sceneOf((h) =>
          externalLinkView(h, {
            label: "詳細を見る",
            href: "/service/1",
            look: "linkInCard",
          }),
        );
        s.expect(
          HtmlLocator.role("link", { name: "詳細を見る" }),
        ).toHaveAttributes({
          href: "/service/1",
          class: DETAIL_LINK_CLASS_OF_REACT_LANDING,
        });
      }),
    );
  });

  it("AC-003 button の部品はメニューの button を今の LP と同じ class で描き、押すと渡した Message が update に届く", async () => {
    const menuButton = HtmlLocator.role("button", { name: "メニュー" });

    await runScoped(
      Effect.gen(function* () {
        const s = yield* sceneOf((h) =>
          buttonView(h, {
            label: "メニュー",
            look: "ghostIconBelowMd",
            icon: Menu,
            onClick: Message.ClickedMenu(),
          }),
        );
        s.expect(menuButton)
          .toHaveAttribute("class", MENU_BUTTON_CLASS_OF_REACT_LANDING)
          .expect(svgIn("button"))
          .toHaveAttribute("class", "h-5 w-5")
          .click(menuButton)
          .expect(Locator.tag("p"))
          .toHaveText("メニューを押した回数 1");
      }),
    );
  });

  it("AC-004 icon の部品は、lucide の icon の図形を今の LP の icon と同じ属性の svg で描く", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* sceneOf((h) => iconView(h, ArrowRight));
        s.expect(Locator.tag("svg")).toHaveAttributes(
          ICON_ATTRIBUTES_OF_REACT_LANDING,
        );
        expect(
          s.all(Locator.tag("path")).map(({ attrs }) => attrs?.["d"]),
        ).toEqual(ARROW_RIGHT_PATHS_OF_REACT_LANDING);
      }),
    );
  });

  it("AC-005 ロゴの部品は今の LP と同じ画像を描き、サービスの名前は Taimei", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* sceneOf(serviceLogoView);
        s.expect(HtmlLocator.role("img", { name: "myservicelogo" }))
          .toHaveAttributes({
            src: "/icons/my-service-logo.png",
            class: "relative object-contain -z-10",
          })
          .expect(Locator.tag("img"))
          .toHaveStyle({ width: "200px", height: "150px" });
      }),
    );
    expect(SERVICE_NAME).toBe("Taimei");
  });
});

describe("#678 プライバシーポリシーの page と application public", () => {
  it("AC-010 application public で /privacy を開くと、今のプライバシーポリシーと同じ文面が出る", async () => {
    const textsOf = (locator: Locator.Locator) =>
      withPublicAppAt("/privacy", ({ root }) =>
        Effect.sync(() => root.all(locator).map(Locator.textOf)),
      );

    expect(await textsOf(HtmlLocator.role("heading", { level: 1 }))).toEqual([
      PRIVACY_TITLE,
    ]);
    expect(await textsOf(HtmlLocator.role("heading", { level: 2 }))).toEqual(
      PRIVACY_SECTION_TITLES,
    );
    expect(await textsOf(Locator.tag("p"))).toEqual(PRIVACY_PARAGRAPHS);
    expect(await textsOf(HtmlLocator.role("listitem"))).toEqual(
      PRIVACY_STORAGE_LOCATIONS,
    );
  });

  it("AC-011 application public で /privacy を開くと、title がプライバシーポリシーになる", async () => {
    expect(
      await withPublicAppAt("/privacy", (app) => Effect.sync(app.title)),
    ).toBe(PRIVACY_TITLE);
  });

  it("AC-012 application public をほかの path で開いた後、URL が /privacy に変わると title がプライバシーポリシーになる", async () => {
    expect(
      await withPublicAppAt("/", (app) =>
        app.navigate("/privacy").pipe(Effect.map(app.title)),
      ),
    ).toBe(PRIVACY_TITLE);
  });

  it("AC-013 application public を /privacy でない path で開くと、プライバシーポリシーの見出しは出ず、title は Taimei", async () => {
    const shown = await withPublicAppAt("/no-such-page", (app) =>
      Effect.sync(() => ({ text: app.root.text(), title: app.title() })),
    );

    expect(shown).toEqual({ text: "Not Found", title: "Taimei" });
  });
});

describe("#677 package.json", () => {
  const manifest = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../../../../package.json"),
      "utf8",
    ),
  );

  it("AC-007 lucide は 0.482.0 に固定されている", () => {
    expect(manifest.dependencies.lucide).toBe("0.482.0");
  });

  it("AC-008 package.json に workspaces が無い", () => {
    expect(manifest).not.toHaveProperty("workspaces");
  });
});
