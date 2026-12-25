import { Effect, Result, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import {
  Me,
  MemberList,
  TeamList,
  TeamPage,
} from "../../../../src/spa-contract";
import { apiOutcomeOf } from "../../shared/api-outcome";
import { SpaHttpClient } from "../../shared/spa-http-client";

export const LoadTarget = UiSchema.TaggedEnum({
  Me: {},
  Teams: {},
  Team: { teamId: Schema.String },
  Members: {},
});
export type LoadTarget = typeof LoadTarget.Type;

const settledWith = <Value, Encoded>(value: Schema.Codec<Value, Encoded>) => ({
  request: Schema.Int,
  result: Schema.Result(value, Schema.String),
});

export const SettledLoad = UiSchema.TaggedEnum({
  Me: settledWith(Me),
  Teams: settledWith(TeamList),
  Team: { teamId: Schema.String, ...settledWith(TeamPage) },
  Members: settledWith(MemberList),
});
export type SettledLoad = typeof SettledLoad.Type;

export const LoadOutcome = UiSchema.TaggedEnum({
  Settled: { load: SettledLoad },
  RequiredSignIn: {},
  ChangedSession: {},
});
export type LoadOutcome = typeof LoadOutcome.Type;

const outcomeOf = <Value>(
  request: Parameters<typeof apiOutcomeOf<Value, LoadOutcome>>[0],
  failedMessage: string,
  toSettledLoad: (result: Result.Result<Value, string>) => SettledLoad,
) =>
  apiOutcomeOf<Value, LoadOutcome>(request, failedMessage, {
    succeeded: (value) =>
      LoadOutcome.Settled({ load: toSettledLoad(Result.succeed(value)) }),
    failed: (message) =>
      LoadOutcome.Settled({ load: toSettledLoad(Result.fail(message)) }),
    requiredSignIn: () => LoadOutcome.RequiredSignIn(),
    changedSession: () => LoadOutcome.ChangedSession(),
  });

const TEAM_LOAD_FAILED = "チームを取得できませんでした";

export class Load extends Command.Service<Load>()(
  "taimei/web/src/app/dashboard/Load",
  {
    args: { target: LoadTarget, request: Schema.Int },
    success: LoadOutcome,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      SpaHttpClient,
      (client) =>
        ({ target, request }) =>
          LoadTarget.match(target, {
            Me: () =>
              outcomeOf(
                client.me.get(),
                "画面を読み込めませんでした",
                (result) => SettledLoad.Me({ request, result }),
              ),
            Teams: () =>
              outcomeOf(client.teams.list(), TEAM_LOAD_FAILED, (result) =>
                SettledLoad.Teams({ request, result }),
              ),
            Team: ({ teamId }) =>
              outcomeOf(
                client.teams.get({ params: { teamId } }),
                TEAM_LOAD_FAILED,
                (result) => SettledLoad.Team({ teamId, request, result }),
              ),
            Members: () =>
              outcomeOf(
                client.members.list(),
                "メンバー一覧を取得できませんでした",
                (result) => SettledLoad.Members({ request, result }),
              ),
          }),
    ),
  );
}
