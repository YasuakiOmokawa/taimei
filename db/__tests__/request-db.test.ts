import type { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import {
  currentCompanySetting,
  poolOf,
} from "@/src/services/__tests__/db/test-db";
import { MAX_LEVEL_ENTRIES_PER_SAVE } from "@/src/spa-contract";
import { withRequestDb } from "../request-db";
import { type UnscopedDb, withCompanyScope } from "../scoped";

const COMPANY = fixtureCompanyId("request_db");

const inRequest = async <T>(use: (db: UnscopedDb) => Promise<T>) => {
  const closing: Promise<unknown>[] = [];
  try {
    return await withRequestDb(
      TEST_DATABASE_URL,
      (promise) => closing.push(promise),
      use,
    );
  } finally {
    expect(closing).toHaveLength(1);
    await Promise.all(closing);
  }
};

it.each(["成功", "失敗"])(
  "要求の接続は最大 5 本で作り (Workers の同時接続 6 本のうち 1 本を Service Binding に残す)、%sした後に閉じる",
  async (result) => {
    let pool: Pool | undefined;

    const outcome = await inRequest(async (db) => {
      pool = poolOf(db);
      if (result === "失敗") {
        throw new Error("handler failed");
      }
      return "成功";
    }).catch(() => "失敗");

    expect([outcome, pool?.options.max, pool?.ended]).toEqual([
      result,
      5,
      true,
    ]);
  },
);

it("事業所の transaction は 1 本の接続を専有し、同じ要求のほかの文に事業所を見せない", () =>
  inRequest((db) =>
    withCompanyScope(db, COMPANY, async () => {
      const { totalCount, idleCount } = poolOf(db);
      expect({ totalCount, idleCount }).toEqual({
        totalCount: 1,
        idleCount: 0,
      });
      expect(await currentCompanySetting(db)).toBeFalsy();
    }),
  ));

it("並行する要求は、それぞれ自分の接続を使う (workerd は別の要求で開いた socket を使い回せない: taimei-auth #91)", async () => {
  const pools = await Promise.all(
    ["a", "b"].map(() => inRequest(async (db) => poolOf(db))),
  );

  expect(new Set(pools).size).toBe(2);
});

it("idle の接続が切れて Pool が 'error' を出しても投げず、console.error に出す (listener の無い 'error' は process を終了させる)", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  await inRequest(async (db) =>
    poolOf(db).emit("error", new Error("idle client error")),
  );

  expect(consoleError).toHaveBeenCalledOnce();
  consoleError.mockRestore();
});

it("レベルの保存の上限の件数は、1 文の INSERT の bind parameter (1 件に 6 個) が PostgreSQL の上限 65535 個に収まる", () => {
  expect(MAX_LEVEL_ENTRIES_PER_SAVE * 6).toBeLessThanOrEqual(65_535);
});
