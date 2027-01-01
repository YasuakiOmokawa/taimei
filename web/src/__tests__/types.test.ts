import { Cause, Option, Predicate, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { expect, it } from "vitest";
import type { CacheSlot } from "../dashboard/cache-slot";
import * as Mutation from "../dashboard/mutation";
import type { Cell } from "../dashboard/skill-matrix";
import { failureMessageOf } from "../shared/failure-message";
import { submittingButtonView } from "../shared/ui/button-view";

const written = (...guarded: readonly unknown[]) =>
  expect(guarded).not.toContain(undefined);

it("次に入る時に取り直さない cache は、取り直しの途中にも、失敗にもならない", () => {
  const refreshing: CacheSlot<string> = {
    _tag: "Refreshing",
    request: 1,
    // @ts-expect-error 取り直しは、画面に入った後にだけ始まる
    onEnter: "keep",
    value: "値",
  };
  const failed: CacheSlot<string> = {
    _tag: "Failed",
    request: 1,
    error: "失敗",
    // @ts-expect-error 失敗した取得は、次に入る時にいつも取り直す
    onEnter: "keep",
  };
  written(refreshing, failed);
});

it("更新の成功は、何を変えたかを省けず、二重に送らせない submit を通さずに始められない", () => {
  const PageMessage = UiSchema.TaggedEnum({ Clicked: {} });
  written(
    // @ts-expect-error changed が無いと、どの cache を古くするかが決まらない
    () => Mutation.Outcome.Succeeded({}),
    () =>
      Html.component({
        name: "Page",
        model: Schema.Null,
        message: PageMessage,
      }).make({
        init: () => null,
        update: {
          Clicked: ($) =>
            Option.match(
              Mutation.submit(
                Mutation.init(),
                Mutation.Sent.CreateTeam({ name: "開発" }),
              ),
              {
                onNone: () => $,
                // @ts-expect-error 更新の結果は page の Message ではないので、結果を受け取らずには流せない
                onSome: ({ command }) => $.run(command),
              },
            ),
        },
        view: (h) => h.p,
      }),
  );
  expect(
    Object.values(Mutation).filter((exported) =>
      Predicate.hasProperty(exported, Command.DefinitionTypeId),
    ),
  ).toEqual([]);
});

it("削除の button が受けるのは、確認の文を持つ更新だけである", () => {
  // @ts-expect-error 確認の文が無い更新は、1 回押しただけで実行する
  const unconfirmed: Mutation.ConfirmedSent = Mutation.Sent.AddSkill({
    teamId: "A",
    name: "設計",
  });
  written(unconfirmed);
});

it("送信の button は、送信中か、止められているか、押した時に何が起きるかを省けない", () => {
  const save = { look: "primarySmall", label: "保存" } as const;
  const idle = { submission: { _tag: "Idle" }, isBlocked: false } as const;
  written(
    (h: Html.H<string>) =>
      // @ts-expect-error 送信中かどうかが無い
      submittingButtonView(h, { ...save, type: "submit", isBlocked: false }),
    (h: Html.H<string>) =>
      // @ts-expect-error 止められているかどうかが無い
      submittingButtonView(h, {
        ...save,
        type: "submit",
        submission: idle.submission,
      }),
    (h: Html.H<string>) =>
      // @ts-expect-error form の外の button は、押した時の Message が要る
      submittingButtonView(h, { ...save, ...idle, type: "button" }),
  );
});

it("未記入の升のレベルと、契約に無い失敗の文言は読めない", () => {
  class Undeclared extends Schema.TaggedError<
    Undeclared,
    { readonly brand: unique symbol }
  >()("Undeclared", {}) {}
  written(
    // @ts-expect-error 記入済みかを見る前に、レベルは読めない
    (cell: Cell) => cell.level,
    // @ts-expect-error 契約に宣言していない失敗は、文言の表に無い
    () => failureMessageOf(Cause.fail(new Undeclared()), "既定"),
  );
});
