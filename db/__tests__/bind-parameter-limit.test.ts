import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { testDb } from "@/src/services/__tests__/db/test-db";
import { MAX_LEVEL_ENTRIES_PER_SAVE } from "@/src/spa-contract";

const POSTGRES_MAX_BIND_PARAMETERS = 65535;
const BIND_PARAMETERS_PER_LEVEL_ENTRY = 6;

const boundParameterCount = async (count: number) => {
  const parameters = Array.from({ length: count }, (_, i) => sql`${i}::int`);
  const { rows } = await testDb.execute<{ count: number }>(
    sql`select cardinality(array[${sql.join(parameters, sql`, `)}]) as "count"`,
  );
  return rows[0]?.count;
};

it("レベルの保存の件数の上限は、1 文の INSERT の bind parameter (1 entry に 6 個) が PostgreSQL の上限 65535 個に収まる", async () => {
  expect(
    MAX_LEVEL_ENTRIES_PER_SAVE * BIND_PARAMETERS_PER_LEVEL_ENTRY,
  ).toBeLessThanOrEqual(POSTGRES_MAX_BIND_PARAMETERS);
  expect(await boundParameterCount(POSTGRES_MAX_BIND_PARAMETERS)).toBe(
    POSTGRES_MAX_BIND_PARAMETERS,
  );
  await expect(
    boundParameterCount(POSTGRES_MAX_BIND_PARAMETERS + 1),
  ).rejects.toThrow();
});
