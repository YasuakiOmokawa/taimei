import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { and, eq, type SQL, sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type {
  PgColumn,
  PgDatabase,
  PgInsertBase,
  PgInsertValue,
  PgInsertWithout,
  PgTable,
  PgUpdateSetSource,
  SelectedFields,
} from "drizzle-orm/pg-core";
import type * as schema from "./drizzle/schema";
import { COMPANY_ID_SETTING, teams } from "./drizzle/schema";
import type { TeamId } from "./ids";

type AnyDb = PgDatabase<NodePgQueryResultHKT, typeof schema>;

export type UnscopedDb = Pick<AnyDb, "transaction" | "execute">;

type CompanyTable = PgTable & { readonly companyId: PgColumn };

type WithoutCompanyId<Values> = Omit<Values, "companyId"> & {
  readonly companyId?: never;
};

type InsertWithoutUpsert<Table extends CompanyTable> = PgInsertWithout<
  PgInsertBase<Table, NodePgQueryResultHKT>,
  false,
  "onConflictDoUpdate"
>;

type Narrowing = readonly (SQL | undefined)[];
type AtLeastOneCondition = readonly [SQL, ...SQL[]];

type Executor = Pick<AnyDb, "execute">;

type Viewer = { readonly userId: string; readonly isManager: boolean };

const resultOf = async (db: Executor, call: SQL): Promise<unknown> => {
  const { rows } = await db.execute<{ result: unknown }>(
    sql`select ${call} as result`,
  );
  return rows[0]?.result;
};

export const companyReadsOf = (db: Executor, companyId: CompanyId) => ({
  teamList: () => resultOf(db, sql`company_team_list(${companyId})`),
  teamMatrix: (teamId: TeamId, { userId, isManager }: Viewer) =>
    resultOf(
      db,
      sql`team_matrix(${companyId}, ${teamId}, ${userId}, ${isManager})`,
    ),
});
export type CompanyReads = ReturnType<typeof companyReadsOf>;

const companyRowsOf = (tx: AnyDb, companyId: CompanyId) => {
  const ownRows = (table: CompanyTable, conditions: Narrowing) =>
    and(
      eq(table.companyId, companyId),
      ...conditions.map((condition) => condition && sql`(${condition})`),
    );
  const insertInto = <Table extends CompanyTable>(
    table: Table,
    rows: readonly WithoutCompanyId<PgInsertValue<Table>>[],
  ) =>
    tx
      .insert(table)
      .values(
        rows.map((row) => ({ ...row, companyId })) as PgInsertValue<Table>[],
      );
  return {
    bumpTeamList: () => resultOf(tx, sql`bump_company_team_list(${companyId})`),
    teamVisibleTo: ({ userId, isManager }: Viewer) =>
      sql`team_visible_to(${companyId}, ${teams.id}, ${userId}, ${isManager})`,
    select: async <Fields extends SelectedFields>(
      table: CompanyTable,
      fields: Fields,
      ...narrowing: Narrowing
    ) => tx.select(fields).from(table).where(ownRows(table, narrowing)),
    selectDistinct: async <Fields extends SelectedFields>(
      table: CompanyTable,
      fields: Fields,
      ...narrowing: Narrowing
    ) => tx.selectDistinct(fields).from(table).where(ownRows(table, narrowing)),
    insert: <Table extends CompanyTable>(
      table: Table,
      rows: readonly WithoutCompanyId<PgInsertValue<Table>>[],
    ): InsertWithoutUpsert<Table> => insertInto(table, rows),
    upsert: <Table extends CompanyTable>(
      table: Table,
      rows: readonly WithoutCompanyId<PgInsertValue<Table>>[],
      conflict: Readonly<{
        target: PgColumn[];
        set: WithoutCompanyId<PgUpdateSetSource<Table>>;
      }>,
    ) =>
      insertInto(table, rows).onConflictDoUpdate({
        target: conflict.target,
        set: conflict.set as PgUpdateSetSource<Table>,
        setWhere: eq(table.companyId, companyId),
      }),
    update: <Table extends CompanyTable>(
      table: Table,
      set: WithoutCompanyId<PgUpdateSetSource<Table>>,
      ...conditions: AtLeastOneCondition
    ) =>
      tx
        .update(table)
        .set(set as PgUpdateSetSource<Table>)
        .where(ownRows(table, conditions)),
    delete: <Table extends CompanyTable>(
      table: Table,
      ...conditions: AtLeastOneCondition
    ) => tx.delete(table).where(ownRows(table, conditions)),
  };
};
export type CompanyRows = ReturnType<typeof companyRowsOf>;

export const withCompanyScope = <T>(
  db: UnscopedDb,
  companyId: CompanyId,
  use: (rows: CompanyRows) => Promise<T>,
) =>
  db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config(${COMPANY_ID_SETTING}, ${companyId}, true)`,
    );
    return use(companyRowsOf(tx, companyId));
  });
