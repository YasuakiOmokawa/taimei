import { Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { ArrowRight, ExternalLink, Menu } from "lucide";
import { describe, expect, it } from "vitest";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import { Submission } from "../../shared/submission";
import { rejectionAlertView } from "../../shared/ui/alert-text-view";
import {
  buttonView,
  externalLinkView,
  newTabButtonLinkView,
} from "../../shared/ui/button-view";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { checkboxView, inputView } from "../../shared/ui/input-view";
import { selectView } from "../../shared/ui/select-view";

const BUTTON_BASE_CLASS_OF_REACT_SMALL =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const ARIA_DISABLED_CLASS =
  "aria-disabled:pointer-events-none aria-disabled:opacity-50";
const SUBMIT_BUTTON_CLASS_OF_REACT_DASHBOARD = `${BUTTON_BASE_CLASS_OF_REACT_SMALL} bg-primary text-primary-foreground hover:bg-primary/90 h-9 rounded-md px-3`;
const REMOVE_BUTTON_CLASS_OF_REACT_DASHBOARD = `${BUTTON_BASE_CLASS_OF_REACT_SMALL} border border-input bg-background h-9 rounded-md px-3 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive`;
const INVITE_LINK_CLASS_OF_REACT_DASHBOARD = `${BUTTON_BASE_CLASS_OF_REACT_SMALL} border border-input bg-background hover:bg-accent hover:text-accent-foreground h-9 rounded-md px-3`;
const CARD_CLASS_OF_REACT_DASHBOARD =
  "rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden";
const CARD_MESSAGE_CLASS_OF_REACT_DASHBOARD =
  "px-6 py-10 text-center text-sm text-muted-foreground";
const NAME_FIELD_CLASS_OF_REACT_DASHBOARD =
  "w-full max-w-xs rounded-md border-input text-sm";
const LEVEL_SELECT_CLASS_OF_REACT_DASHBOARD =
  "rounded-md border-input font-symbol text-sm";
const CHECKBOX_CLASS_OF_REACT_DASHBOARD =
  "size-4 rounded border-input text-primary focus:ring-ring";
const FAILURE_ALERT_CLASS_OF_REACT_DASHBOARD = "text-sm text-destructive";

const BUTTON_BASE_CLASS_OF_LANDING =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const MENU_BUTTON_CLASS_OF_LANDING = `${BUTTON_BASE_CLASS_OF_LANDING} hover:bg-accent hover:text-accent-foreground h-10 w-10 md:hidden`;
const TRY_LINK_CLASS_OF_LANDING =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-11 rounded-md text-base px-8 py-6";
const DETAIL_LINK_CLASS_OF_LANDING = `${BUTTON_BASE_CLASS_OF_REACT_SMALL} text-primary underline-offset-4 hover:underline h-11 rounded-md px-8 mt-2`;

const PartMessage = UiSchema.TaggedEnum({
  TypedName: { value: Schema.String },
  SelectedOption: { value: Schema.String },
  ToggledWantsToLearn: { isChecked: Schema.Boolean },
  ClickedRemove: {},
});
type PartMessage = typeof PartMessage.Type;

const PartModel = Schema.Struct({
  name: Schema.String,
  selected: Schema.String,
  wantsToLearn: Schema.Boolean,
  removeClicks: Schema.Int,
});
type PartModel = typeof PartModel.Type;

const partsProbe = (
  parts: (
    h: Html.H<PartMessage>,
    current: PartModel,
  ) => ReadonlyArray<View.Input<PartMessage>>,
) =>
  Html.component({
    name: "PartsProbe",
    model: PartModel,
    message: PartMessage,
  }).make({
    init: () => ({
      name: "",
      selected: "1",
      wantsToLearn: false,
      removeClicks: 0,
    }),
    update: {
      TypedName: ($, { value }) => $.evolve({ name: value }),
      SelectedOption: ($, { value }) => $.evolve({ selected: value }),
      ToggledWantsToLearn: ($, { isChecked }) =>
        $.evolve({ wantsToLearn: isChecked }),
      ClickedRemove: ($) => $.evolve({ removeClicks: (count) => count + 1 }),
    },
    view: (h, current) =>
      h.div.children(
        ...parts(h, current),
        h.p.children(`名前の値「${current.name}」`),
        h.p.children(`選んだ値「${current.selected}」`),
        h.p.children(`学びたい「${current.wantsToLearn ? "はい" : "いいえ"}」`),
        h.p.children(`削除を押した回数 ${current.removeClicks}`),
      ),
  });

const inScene = (
  parts: Parameters<typeof partsProbe>[0],
  check: (s: HtmlScene.Steps<ReturnType<typeof partsProbe>>) => unknown,
) =>
  runScoped(
    Effect.map(HtmlScene.make(partsProbe(parts), {}), (s) => {
      check(s);
    }),
  );

const inCard = (tag: string) =>
  Locator.inside(Locator.className("shadow-sm"), Locator.tag(tag));

const button = (name: string) => HtmlLocator.role("button", { name });

const link = (name: string | RegExp) => HtmlLocator.role("link", { name });

describe("#682 dashboard が使う UI 部品: card と文言", () => {
  it("AC-001 card の部品は、渡された中身を今の React の card と同じ class の要素の中に描く", () =>
    inScene(
      (h) => [
        cardView(h, h.h2.children("星取表"), h.span.children("card の中身")),
      ],
      (s) =>
        s
          .expect(Locator.className("shadow-sm"))
          .toHaveAttribute("class", CARD_CLASS_OF_REACT_DASHBOARD)
          .expect(inCard("h2"))
          .toHaveText("星取表")
          .expect(inCard("span"))
          .toHaveText("card の中身"),
    ));

  it("AC-002 card の中の文言の部品は、渡された文言を今の React の空の時の文言と同じ class で描く", () =>
    inScene(
      (h) => [cardMessageView(h, "スキルがありません")],
      (s) =>
        s
          .expect(Locator.text("スキルがありません"))
          .toHaveAttribute("class", CARD_MESSAGE_CLASS_OF_REACT_DASHBOARD),
    ));

  it("AC-003 読み込み中の文言の部品は、読み込み中であることを status の役割の要素に描く", () =>
    inScene(
      (h) => [cardLoadingView(h)],
      (s) =>
        s
          .expect(HtmlLocator.role("status"))
          .toHaveText("読み込み中…")
          .expect(HtmlLocator.role("status"))
          .toHaveAttributes({
            "aria-live": "polite",
            class: CARD_MESSAGE_CLASS_OF_REACT_DASHBOARD,
          }),
    ));
});

describe("#682 dashboard が使う UI 部品: input・checkbox・select", () => {
  it("AC-004 名前の input の部品は、label で見つかる input を今の React と同じ class・placeholder・必須の印で描き、入力した値が update に届く", () => {
    const teamName = HtmlLocator.role("textbox", { name: "チーム名" });
    return inScene(
      (h, current) => [
        inputView(h, {
          id: "team-name",
          label: "チーム名",
          value: current.name,
          onInput: (value) => PartMessage.TypedName({ value }),
        }),
      ],
      (s) =>
        s
          .expect(teamName)
          .toHaveAttributes({
            id: "team-name",
            type: "text",
            class: NAME_FIELD_CLASS_OF_REACT_DASHBOARD,
            placeholder: "チーム名",
            required: "",
          })
          .expect(teamName)
          .toHaveValue("")
          .type(teamName, "開発チーム")
          .expect(Locator.text("名前の値「開発チーム」"))
          .toHaveCount(1)
          .expect(teamName)
          .toHaveValue("開発チーム"),
    );
  });

  it("AC-005 checkbox の部品は、label で見つかる checkbox を今の React と同じ class で描き、状態を checked に映し、押すと反対の状態が update に届く", () => {
    const wantsToLearn = HtmlLocator.role("checkbox", {
      name: "設計 を学びたい",
    });
    return inScene(
      (h, current) => [
        checkboxView(h, {
          id: "wants-to-learn-design",
          label: "学びたい",
          accessibleName: "設計 を学びたい",
          isChecked: current.wantsToLearn,
          onToggle: (isChecked) =>
            PartMessage.ToggledWantsToLearn({ isChecked }),
        }),
      ],
      (s) =>
        s
          .expect(wantsToLearn)
          .toHaveAttributes({
            id: "wants-to-learn-design",
            type: "checkbox",
            class: CHECKBOX_CLASS_OF_REACT_DASHBOARD,
          })
          .expect(Locator.tag("label"))
          .toHaveText("学びたい")
          .expect(wantsToLearn)
          .toBeChecked(false)
          .click(wantsToLearn)
          .expect(Locator.text("学びたい「はい」"))
          .toHaveCount(1)
          .expect(wantsToLearn)
          .toBeChecked()
          .click(wantsToLearn)
          .expect(Locator.text("学びたい「いいえ」"))
          .toHaveCount(1)
          .expect(wantsToLearn)
          .toBeChecked(false),
    );
  });

  it("AC-006 select の部品は、label で見つかる select を今の React の 2 つの select と同じ class で描き、選択肢を並べ、選んだ値が update に届く", () => {
    const member = HtmlLocator.role("combobox", { name: "割り当てるメンバー" });
    const level = HtmlLocator.role("combobox", { name: "設計 のレベル" });
    const options = [
      { value: "1", label: "山田" },
      { value: "2", label: "佐藤" },
    ];
    const optionOf = (value: string) =>
      Locator.inside(member, Locator.attr("value", value));
    return inScene(
      (h, current) => [
        selectView(h, {
          id: "member-to-assign",
          label: "割り当てるメンバー",
          value: current.selected,
          options,
          onChange: (value) => PartMessage.SelectedOption({ value }),
          look: "field",
        }),
        selectView(h, {
          id: "level-of-design",
          label: "設計 のレベル",
          value: current.selected,
          options,
          onChange: (value) => PartMessage.SelectedOption({ value }),
          look: "levelSymbol",
        }),
      ],
      (s) =>
        s
          .expect(Locator.tag("select"))
          .toHaveCount(2)
          .expect(member)
          .toHaveAttribute("class", NAME_FIELD_CLASS_OF_REACT_DASHBOARD)
          .expect(level)
          .toHaveAttribute("class", LEVEL_SELECT_CLASS_OF_REACT_DASHBOARD)
          .expect(Locator.inside(member, Locator.tag("option")))
          .toHaveCount(2)
          .expect(optionOf("1"))
          .toHaveText("山田")
          .expect(optionOf("2"))
          .toHaveText("佐藤")
          .expect(member)
          .toHaveValue("1")
          .change(member, "2")
          .expect(Locator.text("選んだ値「2」"))
          .toHaveCount(1)
          .expect(member)
          .toHaveValue("2"),
    );
  });
});

describe("#682 dashboard が使う UI 部品: 失敗の表示", () => {
  it("AC-007 失敗の表示の部品は、失敗した更新の文言を alert の役割と今の React と同じ class で描く", () =>
    inScene(
      (h) => [
        rejectionAlertView(
          h,
          Submission.Rejected({ message: "同じ名前がすでにあります" }),
        ),
      ],
      (s) =>
        s
          .expect(HtmlLocator.role("alert"))
          .toHaveText("同じ名前がすでにあります")
          .expect(HtmlLocator.role("alert"))
          .toHaveAttribute("class", FAILURE_ALERT_CLASS_OF_REACT_DASHBOARD),
    ));

  it("AC-008 失敗の表示の部品は、未送信と送信中の更新には alert を描かない", () =>
    inScene(
      (h) => [
        rejectionAlertView(h, Submission.Idle()),
        rejectionAlertView(h, Submission.Submitting()),
      ],
      (s) => s.expect(HtmlLocator.role("alert")).toBeAbsent(),
    ));
});

describe("#682 dashboard が使う UI 部品: button", () => {
  const submitButton = {
    look: "primarySmall",
    type: "submit",
    submission: Submission.Idle(),
    isBlocked: false,
  } as const;
  const removeButton = {
    ...submitButton,
    look: "destructiveOutlineSmall",
    type: "button",
    onClick: PartMessage.ClickedRemove(),
  } as const;

  it("AC-009 button の部品は、送信の button を type=submit で、今の React の class に aria-disabled の class を足して描く", () =>
    inScene(
      (h) => [buttonView(h, { ...submitButton, label: "チームを作る" })],
      (s) =>
        s.expect(button("チームを作る")).toHaveAttributes({
          type: "submit",
          class: `${SUBMIT_BUTTON_CLASS_OF_REACT_DASHBOARD} ${ARIA_DISABLED_CLASS}`,
          "aria-disabled": false,
        }),
    ));

  it("AC-010 button の部品は、送信中の button と止められた button に aria-disabled を付け、押しても Message を届けない", () =>
    inScene(
      (h) => [
        buttonView(h, {
          ...submitButton,
          label: "保存",
          submission: Submission.Submitting(),
        }),
        buttonView(h, {
          ...submitButton,
          label: "割り当てる",
          isBlocked: true,
        }),
        buttonView(h, {
          ...removeButton,
          label: "外す",
          submission: Submission.Submitting(),
        }),
        buttonView(h, {
          ...removeButton,
          label: "削除",
          submission: Submission.Rejected({ message: "削除できませんでした" }),
        }),
      ],
      (s) =>
        s
          .expect(button("保存"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("割り当てる"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("外す"))
          .toHaveAttribute("aria-disabled", "true")
          .click(button("外す"))
          .expectIgnored()
          .expect(button("削除"))
          .toHaveAttribute("aria-disabled", false)
          .click(button("削除"))
          .expect(Locator.text("削除を押した回数 1"))
          .toHaveCount(1),
    ));

  it("AC-011 button の部品は、取り消せない操作の button を渡された名前で見つかる type=button として描き、押すと渡した Message が update に届く", () => {
    const removeSkill = button("実装 を削除");
    return inScene(
      (h) => [
        buttonView(h, {
          ...removeButton,
          label: "削除",
          accessibleName: "実装 を削除",
        }),
      ],
      (s) =>
        s
          .expect(removeSkill)
          .toHaveText("削除")
          .expect(removeSkill)
          .toHaveAttributes({
            type: "button",
            class: `${REMOVE_BUTTON_CLASS_OF_REACT_DASHBOARD} ${ARIA_DISABLED_CLASS}`,
          })
          .expect(Locator.text("削除を押した回数 0"))
          .toHaveCount(1)
          .click(removeSkill)
          .expect(Locator.text("削除を押した回数 1"))
          .toHaveCount(1),
    );
  });

  const invite = link(/メンバーを招待/);
  const inviteLinkOf = (h: Html.H<PartMessage>) => [
    newTabButtonLinkView(h, {
      label: "メンバーを招待",
      href: "/auth/account/members",
    }),
  ];

  it("AC-012 button の部品は、新しいタブで開く link を今の React のメンバーを招待と同じ class・target・rel・読み上げの文言で描く", () =>
    inScene(inviteLinkOf, (s) =>
      s
        .expect(invite)
        .toHaveAttributes({
          href: "/auth/account/members",
          class: INVITE_LINK_CLASS_OF_REACT_DASHBOARD,
          target: "_blank",
          rel: "noopener noreferrer",
        })
        .expect(invite)
        .toHaveAccessibleName(/^メンバーを招待\s*\(新しいタブで開きます\)$/)
        .expect(Locator.inside(invite, Locator.tag("span")))
        .toHaveAttribute("class", "sr-only"),
    ));

  it("AC-013 新しいタブで開く link の icon は、lucide の ExternalLink の子と同じ数の図形を描く", async () => {
    expect(ExternalLink.length).toBeGreaterThan(0);
    await inScene(inviteLinkOf, (s) =>
      s
        .expect(Locator.inside(invite, Locator.tag("svg")))
        .toHaveAttribute("aria-hidden", "true")
        .expect(Locator.inside(invite, Locator.tag("path")))
        .toHaveCount(ExternalLink.length),
    );
  });

  it("AC-014 LP の 3 つの button と link の class は、今と同じ文字列のままである", () =>
    inScene(
      (h) => [
        buttonView(h, {
          label: "メニュー",
          look: "ghostIconBelowMd",
          icon: Menu,
          onClick: PartMessage.ClickedRemove(),
        }),
        externalLinkView(h, {
          label: "Taimei を試す",
          href: "/auth",
          look: "primaryHero",
          trailingIcon: ArrowRight,
        }),
        externalLinkView(h, {
          label: "詳細を見る",
          href: "/service/1",
          look: "linkInCard",
        }),
      ],
      (s) =>
        s
          .expect(button("メニュー"))
          .toHaveAttribute("class", MENU_BUTTON_CLASS_OF_LANDING)
          .expect(link("Taimei を試す"))
          .toHaveAttribute("class", TRY_LINK_CLASS_OF_LANDING)
          .expect(link("詳細を見る"))
          .toHaveAttribute("class", DETAIL_LINK_CLASS_OF_LANDING),
    ));
});
