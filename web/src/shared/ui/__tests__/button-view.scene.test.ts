import { Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "vitest";
import { runScoped } from "../../__tests__/effect-ui-runners";
import { Submission } from "../../submission";
import { buttonView, externalLinkView } from "../button-view";

const Message = UiSchema.TaggedEnum({ Pressed: {}, SubmittedForm: {} });
type Message = typeof Message.Type;

const received = HtmlLocator.role("status");

const probeOf = (part: (h: Html.H<Message>) => View.Element<Message>) =>
  Html.component({
    name: "ButtonProbe",
    model: Schema.Struct({ received: Schema.String }),
    message: Message,
  }).make({
    init: () => ({ received: "無し" }),
    update: {
      Pressed: ($) => $.evolve({ received: "押された" }),
      SubmittedForm: ($) => $.evolve({ received: "送信された" }),
    },
    view: (h, model) =>
      h.form
        .on("submit", Message.SubmittedForm())
        .children(part(h), h.p.attr("role", "status").children(model.received)),
  });

const save = HtmlLocator.role("button", { name: "保存" });

const saveButton = {
  look: "primarySmall",
  label: "保存",
  submission: Submission.Idle(),
  isBlocked: false,
} as const;

const removeButton = {
  ...saveButton,
  look: "destructiveOutlineSmall",
  type: "button",
  onClick: Message.Pressed(),
} as const;

describe("送信の button", () => {
  it("type が submit の button を押すと form を送信し、type が button の button を押すと渡した Message を送る", async () => {
    await runScoped(
      Effect.gen(function* () {
        const submit = yield* HtmlScene.make(
          probeOf((h) => buttonView(h, { ...saveButton, type: "submit" })),
          {},
        );
        submit.click(save).expect(received).toHaveText("送信された");
        const click = yield* HtmlScene.make(
          probeOf((h) => buttonView(h, removeButton)),
          {},
        );
        click.click(save).expect(received).toHaveText("押された");
      }),
    );
  });

  it.each([
    ["送信中", { submission: Submission.Submitting(), isBlocked: false }],
    ["止められている", { submission: Submission.Idle(), isBlocked: true }],
  ])(
    "%s button は、focus を残したまま無効と読み上げられ、押しても Message も form の送信も届かない",
    async (_, state) => {
      await runScoped(
        Effect.gen(function* () {
          for (const config of [
            { ...saveButton, ...state, type: "submit" } as const,
            { ...removeButton, ...state },
          ]) {
            const s = yield* HtmlScene.make(
              probeOf((h) => buttonView(h, config)),
              {},
            );
            s.expect(save)
              .toHaveAttributes({
                "aria-disabled": "true",
                "data-disabled": "",
                disabled: false,
                tabindex: false,
              })
              .click(save)
              .expectIgnored()
              .expect(received)
              .toHaveText("無し");
          }
        }),
      );
    },
  );

  it("失敗した後の button はまた押せる", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(
          probeOf((h) =>
            buttonView(h, {
              ...removeButton,
              submission: Submission.Rejected({ message: "保存できません" }),
            }),
          ),
          {},
        );
        s.expect(save)
          .toHaveAttribute("aria-disabled", false)
          .click(save)
          .expect(received)
          .toHaveText("押された");
      }),
    );
  });

  it("accessibleName を渡すと読み上げの名前になり、見える文言は label のまま", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(
          probeOf((h) =>
            buttonView(h, {
              ...removeButton,
              accessibleName: "田中さんを外す",
            }),
          ),
          {},
        );
        s.expect(
          HtmlLocator.role("button", { name: "田中さんを外す" }),
        ).toHaveText("保存");
      }),
    );
  });
});

describe("document を離れる link", () => {
  it.each(["primaryHero", "linkInCard", "headerNav", "menuNav"] as const)(
    "look が %s の link は、application の router が横取りしない印 (rel=external) を持つ",
    async (look) => {
      await runScoped(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(
            probeOf((h) =>
              externalLinkView(h, { label: "ログイン", href: "/auth", look }),
            ),
            {},
          );
          s.expect(
            HtmlLocator.role("link", { name: "ログイン" }),
          ).toHaveAttributes({ href: "/auth", rel: "external" });
        }),
      );
    },
  );

  it("押した時の Message を渡せて、click の既定の動作 (document を読み直して移る) は止めない", async () => {
    await runScoped(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(
          probeOf((h) =>
            externalLinkView(h, {
              label: "ログイン",
              href: "/auth",
              look: "menuNav",
              onClick: Message.Pressed(),
            }),
          ),
          {},
        );
        s.click(Locator.tag("a"))
          .expectDefaultPrevented(false)
          .expect(received)
          .toHaveText("押された");
      }),
    );
  });
});
