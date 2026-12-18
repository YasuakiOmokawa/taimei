import { type SQL, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";
import { Team, TeamDetail, TeamNotFound } from "@/src/spa-contract";
import { AuthorizationContext, isManager } from "./authorization-context";
import { CompanyContext } from "./company-context";
import { CompanyTeamList } from "./company-team-list";
import { ReadDb } from "./db-service";
import { type DbFailure, TeamServiceError } from "./failures";
import { decodeTeamId, runQuery } from "./team-queries";

type TeamDetail = typeof TeamDetail.Type;

const decodeTeamDetail = Schema.decodeUnknownEffect(Schema.NullOr(TeamDetail));

const schemaDisagreeingWithMigrationIsDbFailure = <A, E, R>(
  effect: Effect.Effect<A, E | Schema.SchemaError, R>,
) =>
  effect.pipe(
    Effect.catchTag("SchemaError", (cause) =>
      Effect.fail(new TeamServiceError({ cause })),
    ),
  );

type RequestContext = CompanyContext | AuthorizationContext;

export class TeamReads extends Context.Service<
  TeamReads,
  {
    readonly listTeams: Effect.Effect<
      readonly (typeof Team.Type)[],
      DbFailure,
      RequestContext
    >;
    getTeam(
      teamId: string,
    ): Effect.Effect<TeamDetail, TeamNotFound | DbFailure, RequestContext>;
  }
>()("taimei/src/services/TeamReads") {
  static readonly layer = Layer.effect(
    TeamReads,
    Effect.gen(function* () {
      const db = yield* ReadDb;
      const teamList = yield* CompanyTeamList;

      const functionResultOf = (call: SQL) =>
        runQuery(() =>
          db.execute<{ result: unknown }>(sql`select ${call} as result`),
        ).pipe(Effect.map(({ rows }) => rows[0]?.result));

      const requester = Effect.gen(function* () {
        const { companyId } = yield* CompanyContext;
        const { userId, role } = yield* AuthorizationContext;
        return { companyId, userId, isManager: isManager(role) };
      });

      return TeamReads.of({
        listTeams: Effect.gen(function* () {
          const { companyId, userId, isManager } = yield* requester;
          const snapshot = yield* teamList
            .snapshotOr(functionResultOf(sql`company_team_list(${companyId})`))
            .pipe(schemaDisagreeingWithMigrationIsDbFailure);
          return snapshot.teams.filter(
            (team) => isManager || team.assignedUserIds.includes(userId),
          );
        }).pipe(Effect.withSpan("TeamReads.listTeams")),

        getTeam: Effect.fn("TeamReads.getTeam")(function* (teamId: string) {
          const id = yield* decodeTeamId(teamId);
          const { companyId, userId, isManager } = yield* requester;
          const team = yield* functionResultOf(
            sql`team_matrix(${companyId}, ${id}, ${userId}, ${isManager})`,
          ).pipe(
            Effect.flatMap(decodeTeamDetail),
            schemaDisagreeingWithMigrationIsDbFailure,
          );
          if (!team) {
            return yield* new TeamNotFound({ teamId });
          }
          return team;
        }),
      });
    }),
  );
}
