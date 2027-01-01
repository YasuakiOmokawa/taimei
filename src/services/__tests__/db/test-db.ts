import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { type ExtractTablesWithRelations, type SQL, sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "@/db/drizzle/schema";
import {
  COMPANY_ID_SETTING,
  TEAM_LIST_UNBUMPED_SETTING,
} from "@/db/drizzle/schema";
import { type UnscopedDb, withCompanyScope } from "@/db/scoped";
import { TEST_DATABASE_URL } from "./global-setup";

export const ownerDb = drizzle(
  new Pool({ connectionString: TEST_DATABASE_URL }),
  { schema },
);

export const poolOf = (db: UnscopedDb) =>
  (db as unknown as { readonly $client: Pool }).$client;

type Schema = typeof schema;
export type TestDb = PgTransaction<
  NodePgQueryResultHKT,
  Schema,
  ExtractTablesWithRelations<Schema>
>;

const ROLLED_BACK_ON_PURPOSE = Symbol("rolled back on purpose");

export const withRollback = async (fn: (tx: TestDb) => Promise<void>) => {
  await ownerDb
    .transaction(async (tx) => {
      await fn(tx);
      throw ROLLED_BACK_ON_PURPOSE;
    })
    .catch((e: unknown) => {
      if (e !== ROLLED_BACK_ON_PURPOSE) {
        throw e;
      }
    });
};

let rollbackTx: TestDb | undefined;

const currentRollbackTx = () => {
  if (!rollbackTx) {
    throw new Error("withRollbackDb の外で db を使った");
  }
  return rollbackTx;
};

let lastQueued: Promise<unknown> = Promise.resolve();

const oneAtATimeAsPg9Requires = <T>(run: () => PromiseLike<T>): Promise<T> => {
  const queued = lastQueued.then(run);
  lastQueued = queued.catch(() => undefined);
  return queued;
};

export const asAppRole = <T>(tx: TestDb, fn: (app: TestDb) => Promise<T>) =>
  tx.transaction(async (app) => {
    await app.execute(sql`SET LOCAL ROLE taimei_app`);
    const result = await fn(app);
    await app.execute(sql`RESET ROLE`);
    return result;
  });

export const asAppRoleInCompany = <T>(
  tx: TestDb,
  companyId: CompanyId,
  fn: (app: TestDb) => Promise<T>,
) => asAppRole(tx, (app) => withCompanyScope(app, companyId, () => fn(app)));

const inCurrentRollbackAsApp = <T>(fn: (app: TestDb) => Promise<T>) => {
  const tx = currentRollbackTx();
  return oneAtATimeAsPg9Requires(() => asAppRole(tx, fn));
};

export const withCommitCheck = async <T>(
  tx: TestDb,
  fn: (tx: TestDb) => Promise<T>,
) => {
  await tx.execute(
    sql`select set_config(${TEAM_LIST_UNBUMPED_SETTING}, '', true)`,
  );
  const result = await fn(tx);
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  await tx.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
  return result;
};

export const dbInRollback: Pick<TestDb, "transaction" | "execute"> = {
  transaction: (fn) =>
    inCurrentRollbackAsApp((app) => withCommitCheck(app, fn)),
  execute: ((query) =>
    inCurrentRollbackAsApp((app) => app.execute(query))) as TestDb["execute"],
};

export const withRollbackDb = (fn: (tx: TestDb) => Promise<void>) =>
  withRollback(async (tx) => {
    rollbackTx = tx;
    try {
      await fn(tx);
    } finally {
      await lastQueued;
      rollbackTx = undefined;
    }
  });

export const functionValue = async (db: Pick<TestDb, "execute">, call: SQL) => {
  const { rows } = await db.execute<{ value: unknown }>(
    sql`select ${call} as value`,
  );
  return rows[0]?.value;
};

export const currentCompanySetting = async (db: Pick<TestDb, "execute">) => {
  const { rows } = await db.execute<{ company_id: string | null }>(
    sql`select current_setting(${COMPANY_ID_SETTING}, true) as company_id`,
  );
  return rows[0]?.company_id;
};
