import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { eq, sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgColumn, PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "./drizzle/schema";
import { COMPANY_ID_SETTING } from "./drizzle/schema";

type ScopedTable = { companyId: PgColumn };

export const companyFilter = <T extends ScopedTable>(
  table: T,
  companyId: CompanyId,
) => eq(table.companyId, companyId);

type AnyDb = PgDatabase<NodePgQueryResultHKT, typeof schema>;

declare const companyScoped: unique symbol;
export type CompanyScopedDb = AnyDb & { readonly [companyScoped]: true };

export type UnscopedDb = Pick<AnyDb, "transaction" | "execute"> & {
  readonly [companyScoped]?: never;
};

const scoped = (tx: AnyDb) => tx as CompanyScopedDb;

export const withCompanyScope = <T>(
  db: UnscopedDb,
  companyId: CompanyId,
  fn: (tx: CompanyScopedDb) => Promise<T>,
) =>
  db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config(${COMPANY_ID_SETTING}, ${companyId}, true)`,
    );
    return fn(scoped(tx));
  });

export const inSavepoint = <T>(
  db: CompanyScopedDb,
  fn: (tx: CompanyScopedDb) => Promise<T>,
) => db.transaction((tx) => fn(scoped(tx)));
