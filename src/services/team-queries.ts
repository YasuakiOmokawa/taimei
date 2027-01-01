import { eq, type SQL } from "drizzle-orm";
import { Array, Effect, Schema } from "effect";
import {
  type MEMBER_SKILLS_ASSIGNMENT_FK,
  type MEMBER_SKILLS_SKILL_FK,
  type SKILLS_NAME_UNIQUE,
  type SKILLS_TEAM_FK,
  type TEAM_ASSIGNMENTS_TEAM_FK,
  type TEAMS_NAME_UNIQUE,
  teams,
} from "@/db/drizzle/schema";
import { SkillId, TeamId } from "@/db/ids";
import { SkillNotFound, TeamNotFound } from "@/src/spa-contract";
import type { Db } from "./db-service";
import { failureOfDbError, pgErrorOf } from "./failures";

const decodeUnknownTeamId = Schema.decodeUnknownEffect(TeamId);
export const decodeTeamId = (teamId: string) =>
  decodeUnknownTeamId(teamId).pipe(
    Effect.mapError(() => new TeamNotFound({ teamId })),
  );

const decodeUnknownSkillId = Schema.decodeUnknownEffect(SkillId);
export const decodeSkillId = (skillId: string) =>
  decodeUnknownSkillId(skillId).pipe(
    Effect.mapError(() => new SkillNotFound()),
  );

export const RLS_POLICY_VIOLATION = Symbol("rls_policy_violation");
const INSUFFICIENT_PRIVILEGE = "42501";
const RLS_POLICY_VIOLATION_ROUTINE = "ExecWithCheckOptions";

type Violation =
  | typeof TEAMS_NAME_UNIQUE
  | typeof SKILLS_NAME_UNIQUE
  | typeof SKILLS_TEAM_FK
  | typeof TEAM_ASSIGNMENTS_TEAM_FK
  | typeof MEMBER_SKILLS_ASSIGNMENT_FK
  | typeof MEMBER_SKILLS_SKILL_FK
  | typeof RLS_POLICY_VIOLATION;

const violationOf = (cause: unknown) => {
  const error = pgErrorOf(cause);
  return error?.code === INSUFFICIENT_PRIVILEGE &&
    error.routine === RLS_POLICY_VIOLATION_ROUTINE
    ? RLS_POLICY_VIOLATION
    : error?.constraint;
};

type FailureByViolation<Failures> = {
  readonly [Expected in keyof Failures]: Expected extends Violation
    ? () => Failures[Expected]
    : never;
};

export const runQuery = <A, Failures = {}>(
  query: () => PromiseLike<A>,
  failureOf?: FailureByViolation<Failures>,
) =>
  Effect.tryPromise({
    try: async () => query(),
    catch: (cause) => {
      const expected: {
        readonly [violation: PropertyKey]:
          | (() => Failures[keyof Failures])
          | undefined;
      } = failureOf ?? {};
      return expected[violationOf(cause) ?? ""]?.() ?? failureOfDbError(cause);
    },
  });

export const orWhenNone =
  <Missing>(failure: () => Missing) =>
  <Row, E, R>(rows: Effect.Effect<readonly Row[], E, R>) =>
    Effect.filterOrFail(rows, Array.isReadonlyArrayNonEmpty, failure);

export const findTeam = Effect.fnUntraced(function* (
  db: Db["Service"],
  teamId: string,
  narrowing?: SQL,
) {
  const id = yield* decodeTeamId(teamId);
  const [team] = yield* runQuery(() =>
    db.select(teams, { id: teams.id }, eq(teams.id, id), narrowing),
  ).pipe(orWhenNone(() => new TeamNotFound({ teamId })));
  return team;
});
