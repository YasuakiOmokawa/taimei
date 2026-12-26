import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { sql } from "drizzle-orm";
import { Context, Effect, Option, Schema } from "effect";
import { companyTeamListVersions, teams } from "@/db/drizzle/schema";
import { companyFilter, type UnscopedDb } from "@/db/scoped";
import { reportError } from "@/src/lib/report-error";
import { writeInCompanyScope } from "./company-scope";
import { Db } from "./db-service";
import { DbUnavailable } from "./failures";
import { TeamListSnapshot, type TeamListStub } from "./team-list-store";
import { functionResultOf, runQuery } from "./team-queries";

const CALL_TIMEOUT = "1 second";

const reported = (failure: unknown) => Effect.sync(() => reportError(failure));

const ifReached = <A>(call: Effect.Effect<A, unknown>) =>
  call.pipe(
    Effect.timeout(CALL_TIMEOUT),
    Effect.tapError(reported),
    Effect.option,
  );

const retryOnce = Effect.retry({ times: 1 });

const decodeTeamListSnapshot = Schema.decodeUnknownEffect(TeamListSnapshot);

export type TeamListNamespace = {
  getByName(companyId: string): TeamListStub;
};

const teamListFrom = (
  namespace: TeamListNamespace,
  companyId: CompanyId,
  workerVersion: string,
) => {
  const call = <A>(use: (stub: TeamListStub) => A | Promise<A>) =>
    Effect.tryPromise(async () => use(namespace.getByName(companyId)));
  const read = ifReached(call((stub) => stub.read(workerVersion)));
  const replace = (snapshot: TeamListSnapshot) =>
    ifReached(
      call((stub) => stub.replace(workerVersion, snapshot)).pipe(retryOnce),
    );
  const clear = ifReached(call((stub) => stub.clear()).pipe(retryOnce));

  return {
    companyId,
    snapshotOr: <E, R>(load: Effect.Effect<unknown, E, R>) =>
      Effect.gen(function* () {
        const stored = yield* read;
        if (Option.isSome(stored) && stored.value) {
          return stored.value;
        }
        const snapshot = yield* Effect.flatMap(load, decodeTeamListSnapshot);
        if (Option.isSome(stored)) {
          yield* replace(snapshot);
        }
        return snapshot;
      }),
    rewrite: (bumped: unknown) =>
      decodeTeamListSnapshot(bumped).pipe(
        Effect.tapError(reported),
        Effect.flatMap(replace),
        Effect.flatMap(Effect.fromOption),
        Effect.catch(() => clear),
        Effect.asVoid,
      ),
    clear: Effect.asVoid(clear),
    cleared: Effect.map(clear, Option.isSome),
  };
};

export class CompanyTeamList extends Context.Service<
  CompanyTeamList,
  ReturnType<typeof teamListFrom>
>()("taimei/src/services/CompanyTeamList") {
  static readonly from = teamListFrom;
}

const bumpTeamList = (companyId: CompanyId) =>
  Db.use((tx) =>
    functionResultOf(tx, sql`bump_company_team_list(${companyId})`),
  );

const deleteRowsOf = (
  companyId: CompanyId,
  table: typeof teams | typeof companyTeamListVersions,
) =>
  Db.use((tx) =>
    runQuery(() =>
      tx
        .delete(table)
        .where(companyFilter(table, companyId))
        .returning({ companyId: table.companyId }),
    ),
  );

class TeamListNotCleared extends Schema.TaggedError<
  TeamListNotCleared,
  { readonly brand: unique symbol }
>()("TeamListNotCleared", {}) {
  override readonly message =
    "DO の一覧を消せないので、行を消さずに次の回を待つ";
}

export const deleteCompanyTeams = (
  db: UnscopedDb,
  { companyId, clear, cleared }: CompanyTeamList["Service"],
) =>
  Effect.gen(function* () {
    if (!(yield* cleared)) {
      return yield* new TeamListNotCleared();
    }
    yield* writeInCompanyScope(
      db,
      companyId,
      Effect.gen(function* () {
        const deletedTeams = yield* deleteRowsOf(companyId, teams);
        yield* deletedTeams.length > 0
          ? bumpTeamList(companyId)
          : deleteRowsOf(companyId, companyTeamListVersions);
      }),
    ).pipe(Effect.ensuring(clear));
  }).pipe(Effect.uninterruptible);

export const writeTeamList = <A, E>(
  db: UnscopedDb,
  teamList: CompanyTeamList["Service"],
  write: Effect.Effect<A, E, Db>,
) =>
  writeInCompanyScope(
    db,
    teamList.companyId,
    Effect.all([write, bumpTeamList(teamList.companyId)]),
  ).pipe(
    Effect.tapError((failure) =>
      failure instanceof DbUnavailable ? teamList.clear : Effect.void,
    ),
    Effect.tap(([, bumped]) => teamList.rewrite(bumped)),
    Effect.map(([written]) => written),
    Effect.uninterruptible,
  );
