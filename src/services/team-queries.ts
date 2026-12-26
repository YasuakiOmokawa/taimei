import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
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
import { companyFilter, inSavepoint } from "@/db/scoped";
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

export const runQuery = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failureOfDbError });

export const functionResultOf = (
  db: Pick<Db["Service"], "execute">,
  call: SQL,
) =>
  runQuery(() =>
    db.execute<{ result: unknown }>(sql`select ${call} as result`),
  ).pipe(Effect.map(({ rows }) => rows[0]?.result));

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

export const runWrite = <A, Failures>(
  db: Db["Service"],
  run: (tx: Db["Service"]) => Promise<A>,
  failureOf: {
    readonly [Expected in keyof Failures]: Expected extends Violation
      ? () => Failures[Expected]
      : never;
  },
) =>
  Effect.tryPromise({
    try: () => inSavepoint(db, run),
    catch: (cause) => {
      const expected: {
        readonly [violation: PropertyKey]:
          | (() => Failures[keyof Failures])
          | undefined;
      } = failureOf;
      return expected[violationOf(cause) ?? ""]?.() ?? failureOfDbError(cause);
    },
  });

export const findTeam = Effect.fnUntraced(function* (
  db: Db["Service"],
  companyId: CompanyId,
  teamId: string,
  narrowing?: SQL,
) {
  const id = yield* decodeTeamId(teamId);
  const [team] = yield* runQuery(() =>
    db
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.id, id), companyFilter(teams, companyId), narrowing)),
  );
  if (!team) {
    return yield* new TeamNotFound({ teamId });
  }
  return team;
});
