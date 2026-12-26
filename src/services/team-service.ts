import { and, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import {
  MEMBER_SKILLS_ASSIGNMENT_FK,
  MEMBER_SKILLS_SKILL_FK,
  memberSkills,
  teamAssignments,
  teams,
} from "@/db/drizzle/schema";
import { companyFilter } from "@/db/scoped";
import {
  InvalidLevel,
  Level,
  type LevelEntry,
  NotAssigned,
  SkillNotFound,
} from "@/src/spa-contract";
import { Db } from "./db-service";
import {
  AuthorizationContext,
  CompanyContext,
  isManager,
} from "./request-session";
import {
  decodeSkillId,
  findTeam,
  RLS_POLICY_VIOLATION,
  runQuery,
  runWrite,
} from "./team-queries";

const decodeUnknownLevel = Schema.decodeUnknownEffect(Level);
const decodeLevel = (level: number) =>
  decodeUnknownLevel(level).pipe(Effect.mapError(() => new InvalidLevel()));

export const teamService = Effect.gen(function* () {
  const db = yield* Db;
  const { companyId } = yield* CompanyContext;
  const { userId, role } = yield* AuthorizationContext;

  return {
    saveMyLevels: Effect.fn("TeamService.saveMyLevels")(function* (
      teamId: string,
      entries: readonly LevelEntry[],
    ) {
      const team = yield* findTeam(
        db,
        companyId,
        teamId,
        sql`team_visible_to(${companyId}, ${teams.id}, ${userId}, ${isManager(role)})`,
      );
      const levels = yield* Effect.forEach(entries, ({ level }) =>
        decodeLevel(level),
      );
      const skillIds = yield* Effect.forEach(entries, ({ skillId }) =>
        decodeSkillId(skillId),
      );
      if (
        new Set(skillIds.map((id) => id.toLowerCase())).size < skillIds.length
      ) {
        return yield* new InvalidLevel();
      }
      if (entries.length === 0) {
        const [assignment] = yield* runQuery(() =>
          db
            .select({ userId: teamAssignments.userId })
            .from(teamAssignments)
            .where(
              and(
                eq(teamAssignments.teamId, team.id),
                eq(teamAssignments.userId, userId),
                companyFilter(teamAssignments, companyId),
              ),
            ),
        );
        if (!assignment) {
          return yield* new NotAssigned();
        }
        return;
      }
      yield* runWrite(
        db,
        (tx) =>
          tx
            .insert(memberSkills)
            .values(
              entries.map(({ wantsToLearn }, i) => ({
                companyId,
                teamId: team.id,
                skillId: skillIds[i],
                userId,
                level: levels[i],
                wantsToLearn,
              })),
            )
            .onConflictDoUpdate({
              target: [memberSkills.skillId, memberSkills.userId],
              set: {
                teamId: sql.raw(`excluded.${memberSkills.teamId.name}`),
                level: sql.raw(`excluded.${memberSkills.level.name}`),
                wantsToLearn: sql.raw(
                  `excluded.${memberSkills.wantsToLearn.name}`,
                ),
                updatedAt: sql`now()`,
              },
            }),
        {
          [MEMBER_SKILLS_ASSIGNMENT_FK]: () => new NotAssigned(),
          [MEMBER_SKILLS_SKILL_FK]: () => new SkillNotFound(),
          [RLS_POLICY_VIOLATION]: () => new SkillNotFound(),
        },
      );
    }),
  };
});

export type TeamService = Effect.Success<typeof teamService>;
