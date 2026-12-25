import { Effect, Logger, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { expect, it } from "vitest";
import { crashView } from "../crash-view";
import { runOnTestHost } from "./effect-ui-runners";

const Crashing = Html.component({
  name: "Crashing",
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => null,
  update: {},
  view: () => {
    throw new Error("view が落ちた");
  },
});

it("application の root が落ちると、root の代わりに、再読み込みを促す文言を alert で出す", async () => {
  const alert = await runOnTestHost(
    Effect.gen(function* () {
      const root = yield* TestHost.mount(
        Crashing,
        {},
        { fallback: crashView },
      ).pipe(Effect.provide(Logger.layer([])));
      return root.query(HtmlLocator.role("alert"));
    }),
  );

  expect(alert && Locator.textOf(alert)).toBe(
    "画面を表示できませんでした。再読み込みしてください",
  );
});
