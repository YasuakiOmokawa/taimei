import { Effect, Option, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { SkillLevel } from "../../../src/spa-contract";
import { apiOutcomeOf } from "../shared/api-outcome";
import { SpaHttpClient } from "../shared/spa-http-client";
import { Submission } from "../shared/submission";
import { ChangedByMutation } from "./changed-by-mutation";

const ofTeam = { teamId: Schema.String };

const withConfirmation = { confirmation: Schema.String };

export const Sent = UiSchema.TaggedEnum({
  CreateTeam: { name: Schema.String },
  SaveMyLevels: {
    ...ofTeam,
    myUserId: Schema.String,
    entries: Schema.Array(SkillLevel),
  },
  RenameTeam: { ...ofTeam, name: Schema.String },
  AddSkill: { ...ofTeam, name: Schema.String },
  AssignMember: { ...ofTeam, userId: Schema.String },
  RemoveSkill: { ...ofTeam, ...withConfirmation, skillId: Schema.String },
  UnassignMember: { ...ofTeam, ...withConfirmation, userId: Schema.String },
  DeleteTeam: { ...ofTeam, ...withConfirmation },
});
export type Sent = typeof Sent.Type;

export const Outcome = UiSchema.TaggedEnum({
  Succeeded: { changed: ChangedByMutation },
  Failed: { message: Schema.String },
  Canceled: {},
  RequiredSignIn: {},
  ChangedSession: {},
});
export type Outcome = typeof Outcome.Type;

export const Model = UiSchema.TaggedEnum({
  Idle: {},
  Submitting: {
    sent: Sent,
    restoredOnCancel: Schema.Union([
      Submission.cases.Idle,
      Submission.cases.Rejected,
    ]),
  },
  Rejected: { message: Schema.String },
});
export type Model = typeof Model.Type;

type SpaClient = SpaHttpClient["Service"];

type Send = Readonly<{
  request: Effect.Effect<ChangedByMutation, SendFailure>;
  failedMessage: string;
}>;

type SendFailure = Effect.Error<
  ReturnType<
    | SpaClient["teamManagement"][keyof SpaClient["teamManagement"]]
    | SpaClient["myLevels"][keyof SpaClient["myLevels"]]
  >
>;

const sendOf = (client: SpaClient, sent: Sent): Send =>
  Sent.match(sent, {
    CreateTeam: ({ name }) => ({
      request: client.teamManagement
        .create({ payload: { name } })
        .pipe(
          Effect.map(({ id }) => ChangedByMutation.TeamCreated({ teamId: id })),
        ),
      failedMessage: "チームを作れませんでした",
    }),
    SaveMyLevels: ({ teamId, myUserId, entries }) => ({
      request: client.myLevels
        .saveMyLevels({ params: { teamId }, payload: { levels: entries } })
        .pipe(
          Effect.as(ChangedByMutation.MyLevels({ teamId, myUserId, entries })),
        ),
      failedMessage: "保存できませんでした",
    }),
    RenameTeam: ({ teamId, name }) => ({
      request: client.teamManagement
        .rename({ params: { teamId }, payload: { name } })
        .pipe(Effect.as(ChangedByMutation.Team({ teamId }))),
      failedMessage: "名前を変えられませんでした",
    }),
    AddSkill: ({ teamId, name }) => ({
      request: client.teamManagement
        .addSkill({ params: { teamId }, payload: { name } })
        .pipe(Effect.as(ChangedByMutation.Team({ teamId }))),
      failedMessage: "スキルを足せませんでした",
    }),
    AssignMember: ({ teamId, userId }) => ({
      request: client.teamManagement
        .assign({ params: { teamId, userId } })
        .pipe(Effect.as(ChangedByMutation.Team({ teamId }))),
      failedMessage: "割り当てられませんでした",
    }),
    RemoveSkill: ({ teamId, skillId }) => ({
      request: client.teamManagement
        .removeSkill({ params: { skillId } })
        .pipe(Effect.as(ChangedByMutation.Team({ teamId }))),
      failedMessage: "スキルを削除できませんでした",
    }),
    UnassignMember: ({ teamId, userId }) => ({
      request: client.teamManagement
        .unassign({ params: { teamId, userId } })
        .pipe(Effect.as(ChangedByMutation.Team({ teamId }))),
      failedMessage: "外せませんでした",
    }),
    DeleteTeam: ({ teamId }) => ({
      request: client.teamManagement
        .delete({ params: { teamId } })
        .pipe(Effect.as(ChangedByMutation.TeamDeleted({ teamId }))),
      failedMessage: "チームを削除できませんでした",
    }),
  });

const isAccepted = (sent: Sent) =>
  "confirmation" in sent
    ? Effect.sync(() => window.confirm(sent.confirmation))
    : Effect.succeed(true);

class SendMutation extends Command.Service<SendMutation>()(
  "taimei/web/src/dashboard/SendMutation",
  { args: { sent: Sent }, success: Outcome },
) {
  static readonly layer = this.toLayer(
    Effect.map(SpaHttpClient, (client) => ({ sent }) => {
      const { request, failedMessage } = sendOf(client, sent);
      return Effect.flatMap(isAccepted(sent), (accepted) =>
        accepted
          ? apiOutcomeOf<ChangedByMutation, Outcome>(request, failedMessage, {
              succeeded: (changed) => Outcome.Succeeded({ changed }),
              failed: (message) => Outcome.Failed({ message }),
              requiredSignIn: () => Outcome.RequiredSignIn(),
              changedSession: () => Outcome.ChangedSession(),
            })
          : Effect.succeed(Outcome.Canceled()),
      );
    }),
  );
}

export const layer = SendMutation.layer;

export const init = (): Model => Model.Idle();

export const submit = (model: Model, sent: Sent) =>
  Model.is("Submitting")(model)
    ? Option.none()
    : Option.some({
        model: Model.Submitting({ sent, restoredOnCancel: model }),
        command: SendMutation.make({ sent }),
      });

export const settle = <Settled>(
  model: Model,
  outcome: Outcome,
  handlers: Readonly<{
    onChanged: (next: Model, changed: ChangedByMutation) => Settled;
    onUnchanged: (next: Model) => Settled;
    onRequiredSignIn: (next: Model) => Settled;
    onChangedSession: (next: Model) => Settled;
  }>,
) =>
  Outcome.match(outcome, {
    Succeeded: ({ changed }) => handlers.onChanged(Model.Idle(), changed),
    Failed: ({ message }) => handlers.onUnchanged(Model.Rejected({ message })),
    Canceled: () =>
      handlers.onUnchanged(
        Model.is("Submitting")(model) ? model.restoredOnCancel : model,
      ),
    RequiredSignIn: () => handlers.onRequiredSignIn(model),
    ChangedSession: () => handlers.onChangedSession(model),
  });

export const sentLevelsOf = (model: Model) =>
  Model.is("Submitting")(model) && Sent.is("SaveMyLevels")(model.sent)
    ? Option.some(model.sent.entries)
    : Option.none();

export const sentNameOf = (model: Model) =>
  Model.is("Submitting")(model) && "name" in model.sent
    ? Option.some(model.sent.name)
    : Option.none();

export const sentUserIdOf = (model: Model) =>
  Model.is("Submitting")(model) && "userId" in model.sent
    ? Option.some(model.sent.userId)
    : Option.none();
