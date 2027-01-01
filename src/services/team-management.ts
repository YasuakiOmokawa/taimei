import { eq } from "drizzle-orm";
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
  CompanyMembers,
  isManager,
} from "./request-session";
import {
  decodeSkillId,
  decodeTeamId,
  findTeam,
  orWhenNone,
  runQuery,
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
  const companyMembers = yield* CompanyMembers;

  return {
    createTeam: Effect.fn("TeamManagement.createTeam")(function* (
      name: string,
    ) {
      const validName = yield* decodeName(name);
      const [team] = yield* runQuery(
        () =>
          db.insert(teams, [{ name: validName }]).returning({ id: teams.id }),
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
      yield* runQuery(
        () =>
          db
            .update(teams, { name: validName }, eq(teams.id, id))
            .returning({ id: teams.id }),
        { [TEAMS_NAME_UNIQUE]: () => new DuplicateName() },
      ).pipe(orWhenNone(() => new TeamNotFound({ teamId })));
    }),

    deleteTeam: Effect.fn("TeamManagement.deleteTeam")(function* (
      teamId: string,
    ) {
      const id = yield* decodeTeamId(teamId);
      yield* runQuery(() =>
        db.delete(teams, eq(teams.id, id)).returning({ id: teams.id }),
      ).pipe(orWhenNone(() => new TeamNotFound({ teamId })));
    }),

    addSkill: Effect.fn("TeamManagement.addSkill")(function* (
      teamId: string,
      name: string,
    ) {
      const validName = yield* decodeName(name);
      const team = yield* findTeam(db, teamId);
      yield* runQuery(
        () => db.insert(skills, [{ teamId: team.id, name: validName }]),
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
      yield* runQuery(() =>
        db.delete(skills, eq(skills.id, id)).returning({ id: skills.id }),
      ).pipe(orWhenNone(() => new SkillNotFound()));
    }),

    assign: Effect.fn("TeamManagement.assign")(function* (
      teamId: string,
      userId: string,
    ) {
      const team = yield* findTeam(db, teamId);
      if (!companyMembers.some((member) => member.userId === userId)) {
        return yield* new NotCompanyMember({ userId });
      }
      yield* runQuery(
        () =>
          db
            .insert(teamAssignments, [{ teamId: team.id, userId }])
            .onConflictDoNothing(),
        { [TEAM_ASSIGNMENTS_TEAM_FK]: () => new TeamNotFound({ teamId }) },
      );
    }),

    unassign: Effect.fn("TeamManagement.unassign")(function* (
      teamId: string,
      userId: string,
    ) {
      const team = yield* findTeam(db, teamId);
      yield* runQuery(() =>
        db.delete(
          teamAssignments,
          eq(teamAssignments.teamId, team.id),
          eq(teamAssignments.userId, userId),
        ),
      );
    }),
  };
});

export type TeamManagement = Effect.Success<typeof teamManagement>;
