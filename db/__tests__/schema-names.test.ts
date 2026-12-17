import { sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import { withRollback } from "@/src/services/__tests__/db/test-db";
import {
  MEMBER_SKILLS_ASSIGNMENT_FK,
  MEMBER_SKILLS_SKILL_FK,
  memberSkills,
} from "../drizzle/schema";

const POSTGRES_IDENTIFIER_MAX_BYTES = 63;

const drizzleKitDefaultForeignKeyNames = () =>
  getTableConfig(memberSkills).foreignKeys.map((foreignKey) => {
    const { columns, foreignColumns } = foreignKey.reference();
    return [
      getTableConfig(memberSkills).name,
      ...columns.map((column) => column.name),
      getTableConfig(foreignColumns[0].table).name,
      ...foreignColumns.map((column) => column.name),
      "fk",
    ].join("_");
  });

it("member_skills の FK は、drizzle-kit の既定の名前が PostgreSQL の識別子の上限 (63 バイト) を超えるので schema で名前を付け、その名前で DB に作られる", () =>
  withRollback(async (tx) => {
    const { rows } = await tx.execute<{ name: string }>(
      sql`select conname as "name" from pg_constraint where conrelid = 'member_skills'::regclass and contype = 'f'`,
    );

    expect(
      drizzleKitDefaultForeignKeyNames().map(
        (name) => Buffer.byteLength(name) > POSTGRES_IDENTIFIER_MAX_BYTES,
      ),
    ).toEqual([true, true]);
    expect(rows.map(({ name }) => name).sort()).toEqual(
      [MEMBER_SKILLS_ASSIGNMENT_FK, MEMBER_SKILLS_SKILL_FK].sort(),
    );
  }));
