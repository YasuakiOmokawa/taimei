import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { type ExtractTablesWithRelations, type SQL, sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { Pool } from "pg";
import * as schema from "@/db/drizzle/schema";
import {
  COMPANY_ID_SETTING,
  TEAM_LIST_UNBUMPED_SETTING,
} from "@/db/drizzle/schema";
import { withCompanyScope } from "@/db/scoped";
import { Db, ReadDb } from "../../db-service";
import { TEST_DATABASE_URL } from "./global-setup";

export const testDb = drizzle(
  new Pool({ connectionString: TEST_DATABASE_URL }),
  {
    schema,
  },
);

type Schema = typeof schema;
export type TestDb = PgTransaction<
  NodePgQueryResultHKT,
  Schema,
  ExtractTablesWithRelations<Schema>
>;

const rollback = Symbol("rollback");

// drizzle に rollback だけの API が無いので、throw で transaction を中断して巻き戻す
export const withRollback = async (fn: (tx: TestDb) => Promise<void>) => {
  await testDb
    .transaction(async (tx) => {
      await fn(tx);
      throw rollback;
    })
    .catch((e: unknown) => {
      if (e !== rollback) {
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

// pg は 1 本の接続に重ねた query を deprecated とし、pg@9 で失敗させる
const oneAtATime = <T>(run: () => PromiseLike<T>): Promise<T> => {
  const queued = lastQueued.then(run);
  lastQueued = queued.catch(() => undefined);
  return queued;
};

export const APP_ROLE = "taimei_app";

declare const appRole: unique symbol;
type AsAppRole = { readonly [appRole]: true };
export type AppRoleDb = Db["Service"] & AsAppRole;

export const asAppRole = <T>(
  tx: TestDb,
  fn: (app: TestDb & AsAppRole) => Promise<T>,
) =>
  tx.transaction(async (app) => {
    await app.execute(sql.raw(`SET LOCAL ROLE ${APP_ROLE}`));
    const result = await fn(app as TestDb & AsAppRole);
    await app.execute(sql`RESET ROLE`);
    return result;
  });

export const asAppRoleInCompany = <T>(
  tx: TestDb,
  companyId: CompanyId,
  fn: (scoped: AppRoleDb) => Promise<T>,
) =>
  asAppRole(tx, (app) =>
    withCompanyScope(app, companyId, (scoped) => fn(scoped as AppRoleDb)),
  );

export const provideAppDb = (app: AppRoleDb) => Effect.provideService(Db, app);

export type AppRoleReadDb = ReadDb["Service"] & AsAppRole;

export const provideAppReadDb = (app: AppRoleReadDb) =>
  Effect.provideService(ReadDb, app);

const inCurrentRollbackAsApp = <T>(fn: (app: TestDb) => Promise<T>) => {
  const tx = currentRollbackTx();
  return oneAtATime(() => asAppRole(tx, fn));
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

export const teamListVersion = async (
  db: Pick<TestDb, "execute">,
  companyId: string,
) =>
  (
    (await functionValue(db, sql`company_team_list(${companyId})`)) as {
      version: number;
    }
  ).version;

export const currentCompanySetting = async (db: Pick<TestDb, "execute">) => {
  const { rows } = await db.execute<{ company_id: string | null }>(
    sql`select current_setting(${COMPANY_ID_SETTING}, true) as company_id`,
  );
  return rows[0]?.company_id;
};
