import { Effect } from "effect";
import { db } from "@/db/drizzle/client";
import { writeInCompanyScope } from "./company-scope";
import { CompanyTeamList, writeTeamList } from "./company-team-list";
import { ReadDb } from "./db-service";
import {
  AuthorizationContext,
  CompanyContext,
  CompanyMembers,
  type RequestSession,
} from "./request-session";
import { type TeamManagement, teamManagement } from "./team-management";
import { type TeamReads, teamReads } from "./team-reads";
import { type TeamService, teamService } from "./team-service";

const provideSession =
  ({ companyId, userId, role, companyMembers }: RequestSession) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(CompanyContext, { companyId }),
      Effect.provideService(AuthorizationContext, { userId, role }),
      Effect.provideService(CompanyMembers, companyMembers),
    );

export const runTeamReads = <A, E>(
  session: RequestSession,
  use: (reads: TeamReads) => Effect.Effect<A, E>,
) =>
  Effect.flatMap(teamReads, use).pipe(
    Effect.provideService(ReadDb, db),
    Effect.provideService(CompanyTeamList, session.companyTeamList),
    provideSession(session),
  );

export const runTeamService = <A, E>(
  session: RequestSession,
  use: (teams: TeamService) => Effect.Effect<A, E>,
) =>
  writeInCompanyScope(
    db,
    session.companyId,
    Effect.flatMap(teamService, use).pipe(provideSession(session)),
  );

export const runTeamManagement = <A, E>(
  session: RequestSession,
  use: (management: TeamManagement) => Effect.Effect<A, E>,
) =>
  writeTeamList(
    db,
    session.companyTeamList,
    Effect.flatMap(teamManagement, use).pipe(provideSession(session)),
  );
