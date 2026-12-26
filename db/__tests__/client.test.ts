import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import {
  currentCompanySetting,
  type TestDb,
} from "@/src/services/__tests__/db/test-db";
import { MAX_LEVEL_ENTRIES_PER_SAVE } from "@/src/spa-contract";
import { withCompanyScope } from "../scoped";

const COMPANY = fixtureCompanyId("client_test");
const NO_POOL = "runWithRequestPool の Pool も DATABASE_URL の Pool も無い";

const urlNamed = (applicationName: string) => {
  const url = new URL(TEST_DATABASE_URL);
  url.searchParams.set("application_name", applicationName);
  return url.toString();
};

const applicationNameOf = async (db: Pick<TestDb, "execute">) =>
  (
    await db.execute<{ name: string }>(
      sql`select current_setting('application_name') as name`,
    )
  ).rows[0]?.name;

const importClient = async (databaseUrl: string | undefined) => {
  vi.stubEnv("DATABASE_URL", databaseUrl);
  const { db } = await import("../drizzle/client");
  const pools = await import("../drizzle/pool");
  const closing: Promise<unknown>[] = [];
  const inRequestPool = async <T>(name: string, fn: () => Promise<T>) => {
    try {
      return await pools.runWithRequestPool(
        urlNamed(name),
        (promise) => closing.push(promise),
        fn,
      );
    } finally {
      await Promise.all(closing);
    }
  };
  return { db, ...pools, closing, inRequestPool };
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

it.each([
  [
    "DATABASE_URL の Pool",
    "要求の外",
    "node",
    "database_url",
    "database_url 中=事業所 外=なし",
  ],
  [
    "要求の Pool",
    "要求の中",
    "node",
    "database_url",
    "request 中=事業所 外=なし",
  ],
  ["要求の Pool", "要求の中", "node", undefined, "request 中=事業所 外=なし"],
  ["明示的なエラー", "要求の外", "node", undefined, NO_POOL],
  [
    "明示的なエラー (workerd は Worker の環境変数を process.env にも入れるが、その Pool を作らない)",
    "要求の外",
    "Cloudflare-Workers",
    "database_url",
    NO_POOL,
  ],
])(
  "query は %s に流れ、事業所の transaction は 1 本の接続を専有する (%s、%s、DATABASE_URL=%s)",
  async (_, place, userAgent, name, expected) => {
    vi.stubGlobal("navigator", { userAgent });
    const { db, inRequestPool } = await importClient(name && urlNamed(name));
    const seen = () =>
      withCompanyScope(db, COMPANY, async (tx) => {
        const application = await applicationNameOf(tx);
        const inside = await currentCompanySetting(tx);
        const outside = await currentCompanySetting(db);
        return `${application} 中=${inside === COMPANY ? "事業所" : inside} 外=${outside === COMPANY ? "事業所" : "なし"}`;
      });

    const outcome = await (place === "要求の中"
      ? inRequestPool("request", seen)
      : seen()
    ).catch((error: Error) => error.message);

    expect(outcome).toBe(expected);
  },
);

it.each(["成功", "失敗"])(
  "要求の Pool は max 5 で作り (Workers の同時接続 6 本のうち 1 本を Service Binding に残す)、fn が%sした後に閉じて waitUntil に渡す",
  async (result) => {
    const { currentPool, closing, inRequestPool } =
      await importClient(undefined);
    let pool: ReturnType<typeof currentPool> | undefined;

    const outcome = await inRequestPool("request", async () => {
      pool = currentPool();
      if (result === "失敗") {
        throw new Error("handler failed");
      }
      return "成功";
    }).catch(() => "失敗");

    expect([outcome, pool?.options.max, closing.length, pool?.ended]).toEqual([
      result,
      5,
      1,
      true,
    ]);
  },
);

it("idle の接続が切れて Pool が 'error' を出しても投げず、console.error に出す (listener の無い 'error' は process を終了させる)", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const { currentPool, inRequestPool } = await importClient(TEST_DATABASE_URL);
  const failure = new Error("idle client error");

  currentPool().emit("error", failure);
  await inRequestPool("request", async () =>
    currentPool().emit("error", failure),
  );

  expect(consoleError).toHaveBeenCalledTimes(2);
});

it("並行に走る runWithRequestPool は、それぞれ自分の Pool に繋ぐ (workerd は別の要求で開いた socket を使い回せない: taimei-auth #91)", async () => {
  const { db, inRequestPool } = await importClient(undefined);
  const bothEntered = Promise.withResolvers<void>();
  let entered = 0;
  const queryAfterBothEntered = (name: string) =>
    inRequestPool(name, async () => {
      if (++entered === 2) {
        bothEntered.resolve();
      }
      await bothEntered.promise;
      return applicationNameOf(db);
    });

  expect(
    await Promise.all([queryAfterBothEntered("a"), queryAfterBothEntered("b")]),
  ).toEqual(["a", "b"]);
});

it("レベルの保存の上限の件数は、1 文の INSERT の bind parameter (1 件に 6 個) が PostgreSQL の上限 65535 個に収まる", () => {
  expect(MAX_LEVEL_ENTRIES_PER_SAVE * 6).toBeLessThanOrEqual(65_535);
});
