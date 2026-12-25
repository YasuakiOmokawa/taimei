import { Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { ArrowRight, Menu } from "lucide";
import { describe, expect, it } from "vitest";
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
