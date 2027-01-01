import { Effect } from "effect";
import { companyReadsOf, type UnscopedDb } from "@/db/scoped";
import { writeInCompanyScope } from "./company-scope";
import {
  CompanyTeamList,
  type TeamListOf,
  writeTeamList,
} from "./company-team-list";
import { ReadDb } from "./db-service";
import { type MyLevels, myLevels } from "./my-levels";
import {
  AuthorizationContext,
  CompanyMembers,
  type RequestSession,
} from "./request-session";
import { type TeamManagement, teamManagement } from "./team-management";
import { type TeamReads, teamReads } from "./team-reads";

const provideSession =
  ({ userId, role, companyMembers }: RequestSession) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(AuthorizationContext, { userId, role }),
      Effect.provideService(CompanyMembers, companyMembers),
    );

export const runPointsOn =
  (db: UnscopedDb, teamListOf: TeamListOf) => (session: RequestSession) => {
    const { companyId } = session;
    const teamList = teamListOf(companyId);
    return {
      reads: <A, E>(use: (reads: TeamReads) => Effect.Effect<A, E>) =>
        Effect.flatMap(teamReads, use).pipe(
          Effect.provideService(ReadDb, companyReadsOf(db, companyId)),
          Effect.provideService(CompanyTeamList, teamList),
          provideSession(session),
        ),
      myLevels: <A, E>(use: (levels: MyLevels) => Effect.Effect<A, E>) =>
        writeInCompanyScope(
          db,
          companyId,
          Effect.flatMap(myLevels, use).pipe(provideSession(session)),
        ),
      teamManagement: <A, E>(
        use: (management: TeamManagement) => Effect.Effect<A, E>,
      ) =>
        writeTeamList(
          db,
          teamList,
          Effect.flatMap(teamManagement, use).pipe(provideSession(session)),
        ),
    };
  };
export type RunPointsFor = ReturnType<typeof runPointsOn>;
export type RunPoints = ReturnType<RunPointsFor>;
