import type { ExecutionContext } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { membershipAnsweringHost } from "@/src/__tests__/fake-auth-host";
import { testEnv } from "@/src/__tests__/test-env";
import { bindingAnswering } from "@/src/__tests__/test-feature-flag-registry";
import type { Env } from "@/src/app";
import { checkMembershipsOf } from "@/src/auth";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { testDb } from "@/src/services/__tests__/db/test-db";

vi.mock("@sentry/cloudflare", () => ({
  withSentry: (_options: unknown, wrapped: unknown) => wrapped,
  captureException: vi.fn(),
  httpServerIntegration: vi.fn(),
  consoleIntegration: vi.fn(),
}));
vi.mock("@/src/lib/purge-departed", () => ({ purgeDeparted: vi.fn() }));

const ORIGIN = "https://taimei-staging.example";
const VERSION_ID = "version-1";

const loadEntries = async () => {
  vi.resetModules();
  const nonProduction = (await import("../worker")).default;
  const staging = await import("../staging-worker");
  const { purgeDeparted } = await import("@/src/lib/purge-departed");
  const production = await import("@/src/worker");
  return { nonProduction, staging, purgeDeparted, production };
};

const stagingEnv = () =>
  testEnv({
    HYPERDRIVE: { connectionString: TEST_DATABASE_URL },
    AUTH_URL: "https://taimei-auth-staging.example",
    CF_VERSION_METADATA: { id: VERSION_ID },
  });

const collectingContext = () => {
  const waited: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => waited.push(promise),
    passThroughOnException: () => {},
    props: {},
  } as ExecutionContext;
  return { ctx, settled: () => Promise.allSettled(waited) };
};

const markDatabase = () =>
  testDb.execute(
    "CREATE TABLE IF NOT EXISTS non_production_database (marked_at timestamptz NOT NULL DEFAULT now())",
  );
const unmarkDatabase = () =>
  testDb.execute("DROP TABLE IF EXISTS non_production_database");

const COMPANY = fixtureCompanyId("staging-worker");
const AUTH_SERVICE_URL = "http://auth.local:3100";

const devHome = () => new Request(`${ORIGIN}/dev-home`);

beforeEach(unmarkDatabase);
afterEach(async () => {
  vi.doUnmock("@/db/drizzle/pool");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await unmarkDatabase();
});

it("印の表が無い DB では、staging の入口の fetch は本番以外の入口を呼ばずに失敗する", async () => {
  const { nonProduction, staging } = await loadEntries();
  const passed = vi.spyOn(nonProduction, "fetch");
  const { ctx, settled } = collectingContext();

  await expect(
    staging.default.fetch(devHome(), stagingEnv(), ctx),
  ).rejects.toThrow("non_production_database");
  await settled();

  expect(passed).not.toHaveBeenCalled();
});

it("印の表が無い DB では、staging の入口の定期処理は purgeDeparted を呼ばずに失敗する", async () => {
  const { staging, purgeDeparted } = await loadEntries();
  const { ctx, settled } = collectingContext();

  await expect(
    staging.default.scheduled({}, stagingEnv(), ctx),
  ).rejects.toThrow("non_production_database");
  await settled();

  expect(purgeDeparted).not.toHaveBeenCalled();
});

it("印の表がある DB では、受けた env をそのまま本番以外の入口に渡し、GET /dev-home は 302", async () => {
  await markDatabase();
  const { nonProduction, staging } = await loadEntries();
  const passed = vi.spyOn(nonProduction, "fetch");
  const env = stagingEnv();
  const { ctx, settled } = collectingContext();

  const response = await staging.default.fetch(devHome(), env, ctx);
  await settled();

  expect(response.status).toBe(302);
  const [, passedEnv] = passed.mock.calls[0];
  expect(passedEnv).toBe(env);
});

it("staging の入口の観測の route は、x-taimei-testing-released があっても env の binding の答えを返す", async () => {
  await markDatabase();
  const { staging } = await loadEntries();
  const answer = { value: false, reason: "DEFAULT" };
  const { env: flags, getBooleanDetails } = bindingAnswering(
    async () => answer,
  );
  const { ctx, settled } = collectingContext();

  const response = await staging.default.fetch(
    new Request(
      `${ORIGIN}/api/testing/feature-flags/pilot_page?companyId=${COMPANY}`,
      { headers: { "x-taimei-testing-released": "pilot_page" } },
    ),
    { ...stagingEnv(), ...flags },
    ctx,
  );
  await settled();

  expect(await response.json()).toEqual(answer);
  expect(getBooleanDetails).toHaveBeenCalledOnce();
});

it("印の表が無くて失敗した次の要求で、もう一度確かめ、表を作った後なら応答する", async () => {
  const { staging } = await loadEntries();
  const env = stagingEnv();
  const first = collectingContext();
  const second = collectingContext();

  await expect(
    staging.default.fetch(devHome(), env, first.ctx),
  ).rejects.toThrow("non_production_database");
  await first.settled();
  await markDatabase();
  const response = await staging.default.fetch(devHome(), env, second.ctx);
  await second.settled();

  expect(response.status).toBe(302);
});

it("同時に来た要求は印を自分で確かめ、先の要求の確認が失敗しても応答し、確かめ終えた後の要求は確かめ直さない", async () => {
  await markDatabase();
  const checks: string[] = [];
  vi.doMock("@/db/drizzle/pool", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/db/drizzle/pool")>();
    return {
      ...actual,
      runWithRequestPool: (
        ...args: Parameters<typeof actual.runWithRequestPool>
      ) => {
        checks.push("check");
        return checks.length === 1
          ? Promise.reject(new Error("connection lost"))
          : actual.runWithRequestPool(...args);
      },
    };
  });
  const { staging } = await loadEntries();
  const env = stagingEnv();
  const first = collectingContext();
  const second = collectingContext();
  const third = collectingContext();

  const [failed, served] = await Promise.allSettled([
    staging.default.fetch(devHome(), env, first.ctx),
    staging.default.fetch(devHome(), env, second.ctx),
  ]);
  const later = await staging.default.fetch(devHome(), env, third.ctx);
  await Promise.all([first.settled(), second.settled(), third.settled()]);

  expect(failed.status).toBe("rejected");
  expect(served.status === "fulfilled" && served.value.status).toBe(302);
  expect(later.status).toBe(302);
  expect(checks).toHaveLength(2);
});

it("staging の入口の応答は、smoke が新しい version を見分ける Taimei-Staging-Version に version の id を持つ", async () => {
  await markDatabase();
  const { staging } = await loadEntries();
  const { ctx, settled } = collectingContext();

  const response = await staging.default.fetch(devHome(), stagingEnv(), ctx);
  await settled();

  expect(response.headers.get("Taimei-Staging-Version")).toBe(VERSION_ID);
});

it("staging の入口の fetch は、AUTH_SERVICE_URL を持つ env の AUTH を差し替えずに本番の入口に渡し、本番の入口が所属を確かめると binding の fetch が呼ばれ、global の fetch は呼ばれない", async () => {
  await markDatabase();
  const { staging, production } = await loadEntries();
  const { fetch: authBinding, sent } = membershipAnsweringHost(() => ({
    _tag: "Deleted",
  }));
  const globalFetch = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", globalFetch);
  const env = {
    ...stagingEnv(),
    AUTH: { fetch: authBinding },
    AUTH_SERVICE_URL,
  };
  const outcome = Promise.withResolvers<{ reached: Env; check: unknown }>();
  vi.spyOn(production.default, "fetch").mockImplementation(
    async (_, reached) => {
      outcome.resolve({
        reached,
        check: await checkMembershipsOf(reached)({
          companyId: COMPANY,
          userIds: ["u_1"],
        }),
      });
      return new Response();
    },
  );
  const { ctx, settled } = collectingContext();

  await staging.default.fetch(new Request(`${ORIGIN}/`), env, ctx);
  await settled();

  const { reached, check } = await outcome.promise;
  expect(reached.AUTH).toBe(env.AUTH);
  expect(check).toEqual({ _tag: "Deleted" });
  expect(sent).toEqual([["u_1"]]);
  expect(authBinding).toHaveBeenCalledOnce();
  expect(globalFetch).not.toHaveBeenCalled();
});

it("staging の入口の定期処理は、AUTH_SERVICE_URL を持つ env の AUTH を差し替えずに本番の入口に渡し、本番の入口が所属を確かめると binding の fetch が呼ばれ、global の fetch は呼ばれない", async () => {
  await markDatabase();
  const { staging, purgeDeparted } = await loadEntries();
  const { fetch: authBinding, sent } = membershipAnsweringHost(() => ({
    _tag: "Deleted",
  }));
  const globalFetch = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", globalFetch);
  vi.mocked(purgeDeparted).mockImplementation(async ({ checkMemberships }) => {
    await checkMemberships({ companyId: COMPANY, userIds: ["u_1"] });
    return {
      deletedCompanyIds: [],
      removedAssignments: 0,
      skippedCompanyIds: [],
    };
  });
  const env = {
    ...stagingEnv(),
    AUTH: { fetch: authBinding },
    AUTH_SERVICE_URL,
  };
  const { ctx, settled } = collectingContext();

  await staging.default.scheduled({}, env, ctx);
  await settled();

  expect(sent).toEqual([["u_1"]]);
  expect(authBinding).toHaveBeenCalledOnce();
  expect(globalFetch).not.toHaveBeenCalled();
});

it("staging の入口の module は handler と本番の入口と同じ Durable Object の class だけを export する (ほかの値を export すると workerd が起動しない)", async () => {
  const { staging, production } = await loadEntries();

  expect(Object.keys(staging).sort()).toEqual([
    "CompanyTeamListDurableObject",
    "default",
  ]);
  expect(staging.CompanyTeamListDurableObject).toBe(
    production.CompanyTeamListDurableObject,
  );
});

it("印の表が無い DB では、requireMarkedDatabase は表の名前と runbook を示して失敗し、表を作ると通る", async () => {
  const { ctx, settled } = collectingContext();
  vi.resetModules();
  const { requireMarkedDatabase } = await import("../non-production-database");
  const { runWithRequestPool } = await import("@/db/drizzle/pool");
  const check = () =>
    runWithRequestPool(
      TEST_DATABASE_URL,
      (promise) => ctx.waitUntil(promise),
      requireMarkedDatabase,
    );

  await expect(check()).rejects.toThrow(
    /non_production_database[\s\S]*docs\/runbook\/staging\.md/,
  );
  await markDatabase();
  await expect(check()).resolves.toBeUndefined();
  await settled();
});
