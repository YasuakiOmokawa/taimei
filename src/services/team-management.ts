import { and, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { NAME_MAX_LENGTH } from "@/db/column-values";
import {
  SKILLS_NAME_UNIQUE,
  SKILLS_TEAM_FK,
  skills,
  TEAM_ASSIGNMENTS_TEAM_FK,
  TEAMS_NAME_UNIQUE,
  teamAssignments,
  teams,
} from "@/db/drizzle/schema";
import { companyFilter } from "@/db/scoped";
import {
  DuplicateName,
  InvalidName,
  NotCompanyMember,
  NotManager,
  SkillNotFound,
  TeamNotFound,
} from "@/src/spa-contract";
import { Db } from "./db-service";
import {
  AuthorizationContext,
  CompanyContext,
  CompanyMembers,
  isManager,
} from "./request-session";
import {
  decodeSkillId,
  decodeTeamId,
  findTeam,
  runQuery,
  runWrite,
} from "./team-queries";

const decodeTeamOrSkillName = Schema.decodeUnknownEffect(
  Schema.Trim.check(Schema.isBetweenLength(1, NAME_MAX_LENGTH)),
);
const decodeName = (name: string) =>
  decodeTeamOrSkillName(name).pipe(Effect.mapError(() => new InvalidName()));

export const teamManagement = Effect.gen(function* () {
  const { role } = yield* AuthorizationContext;
  if (!isManager(role)) {
    return yield* new NotManager();
  }
  const db = yield* Db;
  const { companyId } = yield* CompanyContext;
  const companyMembers = yield* CompanyMembers;

  return {
    createTeam: Effect.fn("TeamManagement.createTeam")(function* (
      name: string,
    ) {
      const validName = yield* decodeName(name);
      const [team] = yield* runWrite(
        db,
        (tx) =>
          tx
            .insert(teams)
            .values({ companyId, name: validName })
            .returning({ id: teams.id }),
        { [TEAMS_NAME_UNIQUE]: () => new DuplicateName() },
      );
      return team;
    }),

    renameTeam: Effect.fn("TeamManagement.renameTeam")(function* (
      teamId: string,
      name: string,
    ) {
      const validName = yield* decodeName(name);
      const id = yield* decodeTeamId(teamId);
      const renamed = yield* runWrite(
        db,
        (tx) =>
          tx
            .update(teams)
            .set({ name: validName })
            .where(and(eq(teams.id, id), companyFilter(teams, companyId)))
            .returning({ id: teams.id }),
        { [TEAMS_NAME_UNIQUE]: () => new DuplicateName() },
      );
      if (renamed.length === 0) {
        return yield* new TeamNotFound({ teamId });
      }
    }),

    deleteTeam: Effect.fn("TeamManagement.deleteTeam")(function* (
      teamId: string,
    ) {
      const id = yield* decodeTeamId(teamId);
      const deleted = yield* runQuery(() =>
        db
          .delete(teams)
          .where(and(eq(teams.id, id), companyFilter(teams, companyId)))
          .returning({ id: teams.id }),
      );
      if (deleted.length === 0) {
        return yield* new TeamNotFound({ teamId });
      }
    }),

    addSkill: Effect.fn("TeamManagement.addSkill")(function* (
      teamId: string,
      name: string,
    ) {
      const validName = yield* decodeName(name);
      const team = yield* findTeam(db, companyId, teamId);
      yield* runWrite(
        db,
        (tx) =>
          tx
            .insert(skills)
            .values({ companyId, teamId: team.id, name: validName }),
        {
          [SKILLS_TEAM_FK]: () => new TeamNotFound({ teamId }),
          [SKILLS_NAME_UNIQUE]: () => new DuplicateName(),
        },
      );
    }),

    removeSkill: Effect.fn("TeamManagement.removeSkill")(function* (
      skillId: string,
    ) {
      const id = yield* decodeSkillId(skillId);
      const removed = yield* runQuery(() =>
        db
          .delete(skills)
          .where(and(eq(skills.id, id), companyFilter(skills, companyId)))
          .returning({ id: skills.id }),
      );
      if (removed.length === 0) {
        return yield* new SkillNotFound();
      }
    }),

    assign: Effect.fn("TeamManagement.assign")(function* (
      teamId: string,
      userId: string,
    ) {
      const team = yield* findTeam(db, companyId, teamId);
      if (!companyMembers.some((member) => member.userId === userId)) {
        return yield* new NotCompanyMember({ userId });
      }
      yield* runWrite(
        db,
        (tx) =>
          tx
            .insert(teamAssignments)
            .values({ companyId, teamId: team.id, userId })
            .onConflictDoNothing(),
        { [TEAM_ASSIGNMENTS_TEAM_FK]: () => new TeamNotFound({ teamId }) },
      );
    }),

    unassign: Effect.fn("TeamManagement.unassign")(function* (
      teamId: string,
      userId: string,
    ) {
      const team = yield* findTeam(db, companyId, teamId);
      yield* runQuery(() =>
        db
          .delete(teamAssignments)
          .where(
            and(
              eq(teamAssignments.teamId, team.id),
              eq(teamAssignments.userId, userId),
              companyFilter(teamAssignments, companyId),
            ),
          ),
      );
    }),
  };
});

export type TeamManagement = Effect.Success<typeof teamManagement>;
