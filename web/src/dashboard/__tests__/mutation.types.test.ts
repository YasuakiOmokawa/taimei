import { Option, Predicate, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { expect, it } from "vitest";
import { SkillId } from "../../../../db/ids";
import { ChangedByMutation } from "../changed-by-mutation";
import * as Mutation from "../mutation";

const PageMessage = UiSchema.TaggedEnum({
  ClickedCreate: {},
  SettledCreation: { outcome: Mutation.Outcome },
});

const pageDefinition = Html.component({
  name: "CreationProbe",
  model: Schema.Struct({ creation: Mutation.Model }),
  message: PageMessage,
});

const handlers = {
  onChanged: (next: Mutation.Model, { teamId }: ChangedByMutation) => ({
    next,
    reflected: teamId,
  }),
  onUnchanged: (next: Mutation.Model) => ({ next, reflected: "変わらない" }),
  onRequiredSignIn: (next: Mutation.Model) => ({
    next,
    reflected: "ログインへ送る",
  }),
  onChangedSession: (next: Mutation.Model) => ({ next, reflected: "読み直す" }),
};

const CREATE_TEAM = Mutation.Sent.CreateTeam({ name: "開発" });

it("更新の成功は、何を変えたかの宣言を省けない (bun run typecheck で見る)", () => {
  const withoutChanged = () =>
    // @ts-expect-error changed が無いと、成功の後にどの cache を古くするかが決まらない
    Mutation.Outcome.Succeeded({});

  expect(withoutChanged).toBeDefined();
});

it("更新の結果を受け取らない fold は書けない (bun run typecheck で見る)", () => {
  const { onChanged: _, ...withoutChanged } = handlers;
  const dropping = () =>
    Mutation.settle(
      Mutation.init(),
      Mutation.Outcome.Canceled(),
      // @ts-expect-error 何を変えたかを受け取る関数が要る
      withoutChanged,
    );

  expect(dropping).toBeDefined();
});

it("module は Command の定義を export しないので、submit を通さずに更新の Command を作れない", () => {
  expect(
    Object.entries(Mutation).filter(([, exported]) =>
      Predicate.hasProperty(exported, Command.DefinitionTypeId),
    ),
  ).toEqual([]);
});

it("更新の Command は、そのままでは page の Command として返せない (bun run typecheck で見る)", () => {
  const bypassing = () =>
    pageDefinition.make({
      init: () => ({ creation: Mutation.init() }),
      update: {
        ClickedCreate: ($) =>
          Option.match(Mutation.submit($.model.creation, CREATE_TEAM), {
            onNone: () => $,
            onSome: ({ model, command }) =>
              // @ts-expect-error 更新の Command の結果は Mutation の Outcome で、page の Message ではない
              $.evolve({ creation: model }).run(command),
          }),
        SettledCreation: ($) => $.evolve({}),
      },
      view: (h) => h.p.children("作る"),
    });

  expect(bypassing).toBeDefined();
});

it("更新の結果を受け取る fold は書ける (bun run typecheck で見る)", () => {
  const page = pageDefinition.make({
    init: () => ({ creation: Mutation.init() }),
    update: {
      ClickedCreate: ($) =>
        Option.match(Mutation.submit($.model.creation, CREATE_TEAM), {
          onNone: () => $,
          onSome: ({ model, command }) =>
            $.evolve({ creation: model }).run(
              Command.map(command, (outcome) =>
                PageMessage.SettledCreation({ outcome }),
              ),
            ),
        }),
      SettledCreation: ($, { outcome }) =>
        $.evolve({
          creation: Mutation.settle($.model.creation, outcome, handlers).next,
        }),
    },
    view: (h) => h.p.children("作る"),
  });

  expect(page).toBeDefined();
  expect(
    Mutation.settle(
      Mutation.init(),
      Mutation.Outcome.Succeeded({
        changed: ChangedByMutation.TeamCreated({ teamId: "t_new" }),
      }),
      handlers,
    ),
  ).toEqual({ next: Mutation.init(), reflected: "t_new" });
});

it("保存の level に文字列を渡すと型エラーになる (bun run typecheck で見る)", () => {
  const withStringLevel = () =>
    Mutation.Sent.SaveMyLevels({
      teamId: "t_1",
      myUserId: "u_1",
      entries: [
        {
          skillId: SkillId.make("00000000-0000-4000-8000-000000000a01"),
          // @ts-expect-error level は 0〜3 の数で、select の値の文字列のままでは送れない
          level: "2",
          wantsToLearn: false,
        },
      ],
    });

  expect(withStringLevel).toBeDefined();
});
