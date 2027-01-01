import { Effect, Schema } from "effect";
import { TeamDetail, TeamNotFound } from "@/src/spa-contract";
import { CompanyTeamList } from "./company-team-list";
import { ReadDb } from "./db-service";
import { UnexpectedDbAnswer } from "./failures";
import { AuthorizationContext, isManager } from "./request-session";
import { decodeTeamId, runQuery } from "./team-queries";

const decodeTeamDetail = Schema.decodeUnknownEffect(Schema.NullOr(TeamDetail));

const schemaDisagreeingWithMigrationIsDbFailure = <A, E, R>(
  effect: Effect.Effect<A, E | Schema.SchemaError, R>,
) =>
  effect.pipe(
    Effect.catchTag("SchemaError", (cause) =>
      Effect.fail(new UnexpectedDbAnswer({ cause })),
    ),
  );

export const teamReads = Effect.gen(function* () {
  const db = yield* ReadDb;
  const teamList = yield* CompanyTeamList;
  const { userId, role } = yield* AuthorizationContext;
  const seesAllTeams = isManager(role);

  return {
    listTeams: teamList.snapshotOr(runQuery(() => db.teamList())).pipe(
      schemaDisagreeingWithMigrationIsDbFailure,
      Effect.map(({ teams }) =>
        teams.filter(
          (team) => seesAllTeams || team.assignedUserIds.includes(userId),
        ),
      ),
      Effect.withSpan("TeamReads.listTeams"),
    ),

    getTeam: Effect.fn("TeamReads.getTeam")(function* (teamId: string) {
      const id = yield* decodeTeamId(teamId);
      const team = yield* runQuery(() =>
        db.teamMatrix(id, { userId, isManager: seesAllTeams }),
      ).pipe(
        Effect.flatMap(decodeTeamDetail),
        schemaDisagreeingWithMigrationIsDbFailure,
      );
      if (!team) {
        return yield* new TeamNotFound({ teamId });
      }
      return team;
    }),
  };
});

export type TeamReads = Effect.Success<typeof teamReads>;
