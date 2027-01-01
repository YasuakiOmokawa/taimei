import { eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import {
  MEMBER_SKILLS_ASSIGNMENT_FK,
  MEMBER_SKILLS_SKILL_FK,
  memberSkills,
  teamAssignments,
} from "@/db/drizzle/schema";
import {
  InvalidLevel,
  Level,
  type LevelEntry,
  NotAssigned,
  SkillNotFound,
} from "@/src/spa-contract";
import { Db } from "./db-service";
import { AuthorizationContext, isManager } from "./request-session";
import {
  decodeSkillId,
  findTeam,
  orWhenNone,
  RLS_POLICY_VIOLATION,
  runQuery,
} from "./team-queries";

const decodeUnknownLevel = Schema.decodeUnknownEffect(Level);
const decodeLevel = (level: number) =>
  decodeUnknownLevel(level).pipe(Effect.mapError(() => new InvalidLevel()));

export const myLevels = Effect.gen(function* () {
  const db = yield* Db;
  const { userId, role } = yield* AuthorizationContext;

  return {
    save: Effect.fn("MyLevels.save")(function* (
      teamId: string,
      entries: readonly LevelEntry[],
    ) {
      const team = yield* findTeam(
        db,
        teamId,
        db.teamVisibleTo({ userId, isManager: isManager(role) }),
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
        yield* runQuery(() =>
          db.select(
            teamAssignments,
            { userId: teamAssignments.userId },
            eq(teamAssignments.teamId, team.id),
            eq(teamAssignments.userId, userId),
          ),
        ).pipe(orWhenNone(() => new NotAssigned()));
        return;
      }
      yield* runQuery(
        () =>
          db.upsert(
            memberSkills,
            entries.map(({ wantsToLearn }, i) => ({
              teamId: team.id,
              skillId: skillIds[i],
              userId,
              level: levels[i],
              wantsToLearn,
            })),
            {
              target: [memberSkills.skillId, memberSkills.userId],
              set: {
                teamId: sql.raw(`excluded.${memberSkills.teamId.name}`),
                level: sql.raw(`excluded.${memberSkills.level.name}`),
                wantsToLearn: sql.raw(
                  `excluded.${memberSkills.wantsToLearn.name}`,
                ),
                updatedAt: sql`now()`,
              },
            },
          ),
        {
          [MEMBER_SKILLS_ASSIGNMENT_FK]: () => new NotAssigned(),
          [MEMBER_SKILLS_SKILL_FK]: () => new SkillNotFound(),
          [RLS_POLICY_VIOLATION]: () => new SkillNotFound(),
        },
      );
    }),
  };
});

export type MyLevels = Effect.Success<typeof myLevels>;
