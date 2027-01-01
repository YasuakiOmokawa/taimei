import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import {
  Me,
  MemberList,
  TeamList,
  TeamPage,
} from "../../../../src/spa-contract";
import { apiResultOf } from "../../shared/api-result";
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

const TEAM_LOAD_FAILED = "チームを取得できませんでした";

export class Load extends Command.Service<Load>()(
  "taimei/web/src/app/dashboard/Load",
  {
    args: { target: LoadTarget, request: Schema.Int },
    success: SettledLoad,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      SpaHttpClient,
      (client) =>
        ({ target, request }) =>
          LoadTarget.match(target, {
            Me: () =>
              apiResultOf(client.me.get(), "画面を読み込めませんでした").pipe(
                Effect.map((result) => SettledLoad.Me({ request, result })),
              ),
            Teams: () =>
              apiResultOf(client.teams.list(), TEAM_LOAD_FAILED).pipe(
                Effect.map((result) => SettledLoad.Teams({ request, result })),
              ),
            Team: ({ teamId }) =>
              apiResultOf(
                client.teams.get({ params: { teamId } }),
                TEAM_LOAD_FAILED,
              ).pipe(
                Effect.map((result) =>
                  SettledLoad.Team({ teamId, request, result }),
                ),
              ),
            Members: () =>
              apiResultOf(
                client.members.list(),
                "メンバー一覧を取得できませんでした",
              ).pipe(
                Effect.map((result) =>
                  SettledLoad.Members({ request, result }),
                ),
              ),
          }),
    ),
  );
}
