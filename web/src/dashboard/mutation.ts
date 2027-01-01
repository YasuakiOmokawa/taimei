import { Effect, Option, Result, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { SkillLevel } from "../../../src/spa-contract";
import {
  type ApiFailure,
  apiResultOf,
  type SpaClient,
} from "../shared/api-result";
import { SpaHttpClient } from "../shared/spa-http-client";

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
export type ConfirmedSent = Extract<Sent, { readonly confirmation: string }>;

export const Changed = UiSchema.TaggedEnum({
  TeamCreated: { teamId: Schema.String },
  Team: { teamId: Schema.String },
  TeamDeleted: { teamId: Schema.String },
  MyLevels: {
    teamId: Schema.String,
    myUserId: Schema.String,
    entries: Schema.Array(SkillLevel),
  },
});
export type Changed = typeof Changed.Type;

export const Outcome = UiSchema.TaggedEnum({
  Succeeded: { changed: Changed },
  Failed: { message: Schema.String },
  Canceled: {},
});
export type Outcome = typeof Outcome.Type;

const settledStates = {
  Idle: {},
  Rejected: { sent: Sent, message: Schema.String },
};

export const Model = UiSchema.TaggedEnum({
  ...settledStates,
  Submitting: {
    sent: Sent,
    restoredOnCancel: UiSchema.TaggedEnum(settledStates),
  },
});
export type Model = typeof Model.Type;

type Send = Readonly<{
  request: Effect.Effect<Changed, ApiFailure>;
  failedMessage: string;
}>;

const sendOf = (client: SpaClient, sent: Sent): Send =>
  Sent.match(sent, {
    CreateTeam: ({ name }) => ({
      request: client.teamManagement
        .create({ payload: { name } })
        .pipe(Effect.map(({ id }) => Changed.TeamCreated({ teamId: id }))),
      failedMessage: "チームを作れませんでした",
    }),
    SaveMyLevels: ({ teamId, myUserId, entries }) => ({
      request: client.myLevels
        .saveMyLevels({ params: { teamId }, payload: { levels: entries } })
        .pipe(Effect.as(Changed.MyLevels({ teamId, myUserId, entries }))),
      failedMessage: "保存できませんでした",
    }),
    RenameTeam: ({ teamId, name }) => ({
      request: client.teamManagement
        .rename({ params: { teamId }, payload: { name } })
        .pipe(Effect.as(Changed.Team({ teamId }))),
      failedMessage: "名前を変えられませんでした",
    }),
    AddSkill: ({ teamId, name }) => ({
      request: client.teamManagement
        .addSkill({ params: { teamId }, payload: { name } })
        .pipe(Effect.as(Changed.Team({ teamId }))),
      failedMessage: "スキルを足せませんでした",
    }),
    AssignMember: ({ teamId, userId }) => ({
      request: client.teamManagement
        .assign({ params: { teamId, userId } })
        .pipe(Effect.as(Changed.Team({ teamId }))),
      failedMessage: "割り当てられませんでした",
    }),
    RemoveSkill: ({ teamId, skillId }) => ({
      request: client.teamManagement
        .removeSkill({ params: { skillId } })
        .pipe(Effect.as(Changed.Team({ teamId }))),
      failedMessage: "スキルを削除できませんでした",
    }),
    UnassignMember: ({ teamId, userId }) => ({
      request: client.teamManagement
        .unassign({ params: { teamId, userId } })
        .pipe(Effect.as(Changed.Team({ teamId }))),
      failedMessage: "外せませんでした",
    }),
    DeleteTeam: ({ teamId }) => ({
      request: client.teamManagement
        .delete({ params: { teamId } })
        .pipe(Effect.as(Changed.TeamDeleted({ teamId }))),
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
          ? apiResultOf(request, failedMessage).pipe(
              Effect.map(
                Result.match({
                  onSuccess: (changed): Outcome =>
                    Outcome.Succeeded({ changed }),
                  onFailure: (message): Outcome => Outcome.Failed({ message }),
                }),
              ),
            )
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

export const settled = (model: Model, sent: Sent, outcome: Outcome): Model =>
  Outcome.match(outcome, {
    Succeeded: () => Model.Idle(),
    Failed: ({ message }) => Model.Rejected({ sent, message }),
    Canceled: () =>
      Model.is("Submitting")(model) ? model.restoredOnCancel : model,
  });

export const savedBetween = (previous: Model, next: Model): Model =>
  Model.is("Submitting")(previous) && Model.is("Idle")(next)
    ? previous
    : Model.Idle();

export const sentLevelsOf = (model: Model) =>
  "sent" in model && Sent.is("SaveMyLevels")(model.sent)
    ? Option.some(model.sent.entries)
    : Option.none();

export const sentNameOf = (model: Model) =>
  "sent" in model && "name" in model.sent
    ? Option.some(model.sent.name)
    : Option.none();

export const sentUserIdOf = (model: Model) =>
  "sent" in model && "userId" in model.sent
    ? Option.some(model.sent.userId)
    : Option.none();
