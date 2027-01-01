import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { type Cause, Effect, Exit } from "effect";
import { type UnscopedDb, withCompanyScope } from "@/db/scoped";
import { Db } from "./db-service";
import { type DbFailure, failureOfDbError } from "./failures";

class RolledBack<E> {
  constructor(readonly cause: Cause.Cause<E>) {}
}

export const writeInCompanyScope = <A, E>(
  db: UnscopedDb,
  companyId: CompanyId,
  write: Effect.Effect<A, E, Db>,
): Effect.Effect<A, E | DbFailure> =>
  Effect.tryPromise({
    try: () =>
      withCompanyScope(db, companyId, async (rows) => {
        const exit = await Effect.runPromiseExit(
          Effect.provideService(write, Db, rows),
        );
        if (Exit.isFailure(exit)) {
          throw new RolledBack(exit.cause);
        }
        return exit.value;
      }),
    catch: (error): RolledBack<E> | DbFailure =>
      error instanceof RolledBack ? error : failureOfDbError(error),
  }).pipe(
    Effect.catchIf(
      (failure) => failure instanceof RolledBack,
      ({ cause }) => Effect.failCause(cause),
    ),
  );
