import { Effect, Option, Schema, Struct } from "effect";
import { Command, type Update } from "foldkit";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import { SkillLevel } from "../../../src/spa-contract";
import { failureMessageOf } from "../shared/failure-message";
import { SpaHttpClient } from "../shared/spa-http-client";
import { Submission } from "../shared/submission";
import { ChangedByMutation } from "./changed-by-mutation";

const Succeeded = {
  changed: ChangedByMutation,
  maybeCreatedTeamId: Schema.Option(Schema.String),
};

export const Message = defineMessageUnion({
  SucceededMutation: Succeeded,
  FailedMutation: { message: Schema.String },
  CanceledMutation: {},
  RequiredSignIn: {},
  ChangedSession: {},
});
export type Message = typeof Message.Type;

export const OutMessage = defineMessageUnion({
  SucceededMutation: Succeeded,
  RequiredSignIn: {},
  ChangedSession: {},
});
export type OutMessage = typeof OutMessage.Type;

const CREATE_TEAM_FAILED = "チームを作れませんでした";
const SAVE_MY_LEVELS_FAILED = "保存できませんでした";
const RENAME_TEAM_FAILED = "名前を変えられませんでした";
const DELETE_TEAM_FAILED = "チームを削除できませんでした";
const ADD_SKILL_FAILED = "スキルを足せませんでした";
const REMOVE_SKILL_FAILED = "スキルを削除できませんでした";
const ASSIGN_MEMBER_FAILED = "割り当てられませんでした";
const UNASSIGN_MEMBER_FAILED = "外せませんでした";

type SpaClient = SpaHttpClient["Service"];

type MutationFailure = Effect.Error<
  ReturnType<
    | SpaClient["teamManagement"][keyof SpaClient["teamManagement"]]
    | SpaClient["myLevels"][keyof SpaClient["myLevels"]]
  >
>;

const settledBy = <Value>(
  send: Effect.Effect<Value, MutationFailure, SpaHttpClient>,
  fallbackMessage: string,
  toSucceeded: (value: Value) => ReturnType<typeof Message.SucceededMutation>,
) =>
  send.pipe(
    Effect.map(toSucceeded),
    Effect.catchTags({
      Unauthenticated: () => Effect.succeed(Message.RequiredSignIn()),
      SessionChanged: () => Effect.succeed(Message.ChangedSession()),
      HttpClientError: Effect.die,
      SchemaError: Effect.die,
    }),
    Effect.catchCause((cause) =>
      Effect.succeed(
        Message.FailedMutation({
          message: failureMessageOf(cause, fallbackMessage),
        }),
      ),
    ),
  );

const SETTLED_MESSAGES = [
  Message.SucceededMutation,
  Message.FailedMutation,
  Message.RequiredSignIn,
  Message.ChangedSession,
] as const;

const CONFIRMED_MESSAGES = [
  ...SETTLED_MESSAGES,
  Message.CanceledMutation,
] as const;

const changedTeam = (teamId: string) => () =>
  Message.SucceededMutation({
    changed: ChangedByMutation.Team({ teamId }),
    maybeCreatedTeamId: Option.none(),
  });

const afterConfirmation = <Settled, Requirements>(
  confirmation: string,
  settle: Effect.Effect<Settled, never, Requirements>,
) =>
  Effect.sync(() => window.confirm(confirmation)).pipe(
    Effect.flatMap(
      (
        isConfirmed,
      ): Effect.Effect<
        Settled | ReturnType<typeof Message.CanceledMutation>,
        never,
        Requirements
      > => (isConfirmed ? settle : Effect.succeed(Message.CanceledMutation())),
    ),
  );

const CreateTeamArgs = { name: Schema.String };

export const CreateTeam = Command.define("CreateTeam", {
  args: CreateTeamArgs,
  messages: SETTLED_MESSAGES,
  execute: ({ name }) =>
    settledBy(
      SpaHttpClient.use((client) =>
        client.teamManagement.create({ payload: { name } }),
      ),
      CREATE_TEAM_FAILED,
      ({ id }) =>
        Message.SucceededMutation({
          changed: ChangedByMutation.TeamList(),
          maybeCreatedTeamId: Option.some(id),
        }),
    ),
});

export const SaveMyLevelsArgs = {
  teamId: Schema.String,
  myUserId: Schema.String,
  entries: Schema.Array(SkillLevel),
};

export const SaveMyLevels = Command.define("SaveMyLevels", {
  args: SaveMyLevelsArgs,
  messages: SETTLED_MESSAGES,
  execute: ({ teamId, myUserId, entries }) =>
    settledBy(
      SpaHttpClient.use((client) =>
        client.myLevels.saveMyLevels({
          params: { teamId },
          payload: { levels: entries },
        }),
      ),
      SAVE_MY_LEVELS_FAILED,
      () =>
        Message.SucceededMutation({
          changed: ChangedByMutation.MyLevels({ teamId, myUserId, entries }),
          maybeCreatedTeamId: Option.none(),
        }),
    ),
});

export const RenameTeamArgs = { teamId: Schema.String, name: Schema.String };

export const RenameTeam = Command.define("RenameTeam", {
  args: RenameTeamArgs,
  messages: SETTLED_MESSAGES,
  execute: ({ teamId, name }) =>
    settledBy(
      SpaHttpClient.use((client) =>
        client.teamManagement.rename({ params: { teamId }, payload: { name } }),
      ),
      RENAME_TEAM_FAILED,
      changedTeam(teamId),
    ),
});

export const AddSkillArgs = { teamId: Schema.String, name: Schema.String };

export const AddSkill = Command.define("AddSkill", {
  args: AddSkillArgs,
  messages: SETTLED_MESSAGES,
  execute: ({ teamId, name }) =>
    settledBy(
      SpaHttpClient.use((client) =>
        client.teamManagement.addSkill({
          params: { teamId },
          payload: { name },
        }),
      ),
      ADD_SKILL_FAILED,
      changedTeam(teamId),
    ),
});

export const AssignMemberArgs = {
  teamId: Schema.String,
  userId: Schema.String,
};

export const AssignMember = Command.define("AssignMember", {
  args: AssignMemberArgs,
  messages: SETTLED_MESSAGES,
  execute: ({ teamId, userId }) =>
    settledBy(
      SpaHttpClient.use((client) =>
        client.teamManagement.assign({ params: { teamId, userId } }),
      ),
      ASSIGN_MEMBER_FAILED,
      changedTeam(teamId),
    ),
});

export const RemoveSkillArgs = {
  teamId: Schema.String,
  skillId: Schema.String,
  confirmation: Schema.String,
};

export const RemoveSkill = Command.define("RemoveSkill", {
  args: RemoveSkillArgs,
  messages: CONFIRMED_MESSAGES,
  execute: ({ teamId, skillId, confirmation }) =>
    afterConfirmation(
      confirmation,
      settledBy(
        SpaHttpClient.use((client) =>
          client.teamManagement.removeSkill({ params: { skillId } }),
        ),
        REMOVE_SKILL_FAILED,
        changedTeam(teamId),
      ),
    ),
});

export const UnassignMemberArgs = {
  teamId: Schema.String,
  userId: Schema.String,
  confirmation: Schema.String,
};

export const UnassignMember = Command.define("UnassignMember", {
  args: UnassignMemberArgs,
  messages: CONFIRMED_MESSAGES,
  execute: ({ teamId, userId, confirmation }) =>
    afterConfirmation(
      confirmation,
      settledBy(
        SpaHttpClient.use((client) =>
          client.teamManagement.unassign({ params: { teamId, userId } }),
        ),
        UNASSIGN_MEMBER_FAILED,
        changedTeam(teamId),
      ),
    ),
});

export const DeleteTeamArgs = {
  teamId: Schema.String,
  confirmation: Schema.String,
};

export const DeleteTeam = Command.define("DeleteTeam", {
  args: DeleteTeamArgs,
  messages: CONFIRMED_MESSAGES,
  execute: ({ teamId, confirmation }) =>
    afterConfirmation(
      confirmation,
      settledBy(
        SpaHttpClient.use((client) =>
          client.teamManagement.delete({ params: { teamId } }),
        ),
        DELETE_TEAM_FAILED,
        () =>
          Message.SucceededMutation({
            changed: ChangedByMutation.TeamDeleted({ teamId }),
            maybeCreatedTeamId: Option.none(),
          }),
      ),
    ),
});

export const Sent = defineTaggedUnion({
  CreateTeam: CreateTeamArgs,
  SaveMyLevels: SaveMyLevelsArgs,
  RenameTeam: RenameTeamArgs,
  AddSkill: AddSkillArgs,
  AssignMember: AssignMemberArgs,
  RemoveSkill: RemoveSkillArgs,
  UnassignMember: UnassignMemberArgs,
  DeleteTeam: DeleteTeamArgs,
});
export type Sent = typeof Sent.Type;

export const Model = defineTaggedUnion({
  Idle: {},
  Submitting: {
    sent: Sent,
    restoredOnCancel: Schema.Union([Submission.Idle, Submission.Rejected]),
  },
  Rejected: { message: Schema.String },
});
export type Model = typeof Model.Type;

const argsOf = <A extends { readonly _tag: string }>(sent: A) =>
  Struct.omit(sent, ["_tag"]);

const commandOf = (sent: Sent) =>
  Sent.match<Command.Command<Message, never, SpaHttpClient>>(sent, {
    CreateTeam: (create) => CreateTeam(argsOf(create)),
    SaveMyLevels: (save) => SaveMyLevels(argsOf(save)),
    RenameTeam: (rename) => RenameTeam(argsOf(rename)),
    AddSkill: (add) => AddSkill(argsOf(add)),
    AssignMember: (assign) => AssignMember(argsOf(assign)),
    RemoveSkill: (remove) => RemoveSkill(argsOf(remove)),
    UnassignMember: (unassign) => UnassignMember(argsOf(unassign)),
    DeleteTeam: (remove) => DeleteTeam(argsOf(remove)),
  });

export const sentLevelsOf = (model: Model) =>
  Model.guards.Submitting(model) && Sent.guards.SaveMyLevels(model.sent)
    ? Option.some(model.sent.entries)
    : Option.none();

export const init = (): Model => Model.Idle();

export const update = (model: Model, message: Message) =>
  Message.match<
    Update.ReturnWithOutMessage<Model, Message, OutMessage, SpaHttpClient>
  >(message, {
    SucceededMutation: ({ changed, maybeCreatedTeamId }) => ({
      model: Model.Idle(),
      outMessage: OutMessage.SucceededMutation({ changed, maybeCreatedTeamId }),
    }),
    FailedMutation: ({ message: rejection }) => ({
      model: Model.Rejected({ message: rejection }),
    }),
    CanceledMutation: () => ({
      model: Model.guards.Submitting(model) ? model.restoredOnCancel : model,
    }),
    RequiredSignIn: () => ({ model, outMessage: OutMessage.RequiredSignIn() }),
    ChangedSession: () => ({ model, outMessage: OutMessage.ChangedSession() }),
  });

const submitWith = (
  model: Model,
  sent: Sent,
): Update.Return<Model, Message, SpaHttpClient> =>
  Model.guards.Submitting(model)
    ? { model }
    : {
        model: Model.Submitting({ sent, restoredOnCancel: model }),
        commands: [commandOf(sent)],
      };

export const submitCreateTeam = (model: Model, name: string) =>
  submitWith(model, Sent.CreateTeam({ name }));

export const submitSaveMyLevels = (
  model: Model,
  save: Schema.Struct.Type<typeof SaveMyLevelsArgs>,
) => submitWith(model, Sent.SaveMyLevels(save));

export const submitRenameTeam = (
  model: Model,
  rename: Schema.Struct.Type<typeof RenameTeamArgs>,
) => submitWith(model, Sent.RenameTeam(rename));

export const submitAddSkill = (
  model: Model,
  add: Schema.Struct.Type<typeof AddSkillArgs>,
) => submitWith(model, Sent.AddSkill(add));

export const submitAssignMember = (
  model: Model,
  assign: Schema.Struct.Type<typeof AssignMemberArgs>,
) => submitWith(model, Sent.AssignMember(assign));

export const submitRemoveSkill = (
  model: Model,
  remove: Schema.Struct.Type<typeof RemoveSkillArgs>,
) => submitWith(model, Sent.RemoveSkill(remove));

export const submitUnassignMember = (
  model: Model,
  unassign: Schema.Struct.Type<typeof UnassignMemberArgs>,
) => submitWith(model, Sent.UnassignMember(unassign));

export const submitDeleteTeam = (
  model: Model,
  remove: Schema.Struct.Type<typeof DeleteTeamArgs>,
) => submitWith(model, Sent.DeleteTeam(remove));
