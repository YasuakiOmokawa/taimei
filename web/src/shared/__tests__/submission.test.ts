import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { expect, it } from "vitest";
import { Submission } from "../submission";
import { runScoped } from "./effect-ui-runners";

const Message = UiSchema.TaggedEnum({
  SubmittedForm: {},
  FailedSubmit: { message: Schema.String },
});

const Form = Html.component({
  name: "SubmissionForm",
  model: Schema.Struct({ submission: Submission }),
  message: Message,
}).make({
  init: () => ({ submission: Submission.Idle() }),
  update: {
    SubmittedForm: ($) => $.evolve({ submission: Submission.Submitting() }),
    FailedSubmit: ($, { message }) =>
      $.evolve({ submission: Submission.Rejected({ message }) }),
  },
  view: (h) => h.div,
});

it("Submission は component の Model に置けて、送信前・送信中・失敗の 3 つの状態だけを持つ", async () => {
  const states = await runScoped(
    Effect.gen(function* () {
      const s = yield* Story.make(Form, {});
      const before = s.model.submission;
      s.send(Message.SubmittedForm());
      const during = s.model.submission;
      s.send(Message.FailedSubmit({ message: "保存できません" }));
      return [before, during, s.model.submission];
    }),
  );

  expect(states).toEqual([
    Submission.Idle(),
    Submission.Submitting(),
    Submission.Rejected({ message: "保存できません" }),
  ]);
  expect(Object.keys(Submission.cases)).toEqual([
    "Idle",
    "Submitting",
    "Rejected",
  ]);
});

it("失敗の状態は、文言が無いと作れない (typecheck で検査する)", () => {
  // @ts-expect-error message を省いている
  const rejectedWithoutMessage = () => Submission.Rejected();

  expect(rejectedWithoutMessage).toBeTypeOf("function");
});
