import { DrizzleQueryError } from "drizzle-orm";
import { Effect } from "effect";
import type { Pool } from "pg";
import { afterEach, expect, it, vi } from "vitest";
import { db } from "@/db/drizzle/client";
import { currentPool } from "@/db/drizzle/pool";
import { collectingContext, testEnv } from "@/src/__tests__/test-env";
import { bindingAnswering } from "@/src/__tests__/test-feature-flag-registry";
import { purgeDeparted } from "@/src/lib/purge-departed";
import { COMPANY_A } from "@/src/services/__tests__/db/seed";
import { emptyTeamListStore } from "@/src/services/__tests__/request";
import type { Env } from "../app";
import worker from "../worker";
import { failingWith, sessionAnswerOf, signedInHost } from "./fake-auth-host";

vi.mock("@/src/lib/purge-departed", () => ({ purgeDeparted: vi.fn() }));
vi.mock("../feature-flag-registry", async () => ({
  FEATURE_FLAG_REGISTRY: (await import("./test-feature-flag-registry"))
    .TEST_FLAG_REGISTRY,
}));

const sentry = vi.hoisted(() => ({
  withSentry: vi.fn((_options: unknown, wrapped: unknown) => wrapped),
  captureException: vi.fn(),
  httpServerIntegration: vi.fn((options: unknown) => ({ http: options })),
  consoleIntegration: vi.fn((options: unknown) => ({ console: options })),
}));
vi.mock("@sentry/cloudflare", () => sentry);
const [[optionsOf, wrapped]] = sentry.withSentry.mock.calls;

const CONNECTION_STRING = "postgres://scheduled@127.0.0.1:1/taimei";
const PURGE_REPORT = {
  deletedCompanyIds: [],
  removedAssignments: 0,
  skippedCompanyIds: [],
};

const envWith = (
  fetch: typeof globalThis.fetch = vi.fn(),
  overrides: Partial<Env> = {},
) =>
  testEnv({
    HYPERDRIVE: { connectionString: CONNECTION_STRING },
    AUTH: { fetch },
    ...overrides,
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(purgeDeparted).mockReset();
  sentry.captureException.mockClear();
});

it("定期処理は、要求ごとの Pool の中で、db・始めた時刻・binding への照合・事業所の DO を purgeDeparted に渡し、結果を出して Pool を閉じる", async () => {
  let pool: Pool | undefined;
  vi.mocked(purgeDeparted).mockImplementation(async () => {
    pool = currentPool();
    return PURGE_REPORT;
  });
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const binding = failingWith(500);
  const store = emptyTeamListStore();
  const getByName = vi.fn(() => store);
  const { ctx, waited } = collectingContext();
  const before = Date.now();

  await worker.scheduled?.(
    {} as never,
    envWith(binding, { COMPANY_TEAM_LIST: { getByName } }),
    ctx,
  );
  await Promise.all(waited);

  expect(purgeDeparted).toHaveBeenCalledOnce();
  const [{ db: passed, startedAt, checkMemberships, teamListOf }] =
    vi.mocked(purgeDeparted).mock.calls[0];
  expect(passed).toBe(db);
  expect(startedAt.getTime()).toBeGreaterThanOrEqual(before);
  expect(startedAt.getTime()).toBeLessThanOrEqual(Date.now());
  await checkMemberships({ companyId: COMPANY_A, userIds: ["u_1"] });
  expect(binding).toHaveBeenCalledOnce();
  await Effect.runPromise(
    teamListOf(COMPANY_A).rewrite({ version: 2, teams: [] }),
  );
  expect(getByName).toHaveBeenCalledExactlyOnceWith(COMPANY_A);
  expect(store.read("v1")).toEqual({ version: 2, teams: [] });
  expect(info).toHaveBeenCalledExactlyOnceWith("purge-departed", PURGE_REPORT);
  expect([pool?.options.connectionString, waited.length, pool?.ended]).toEqual([
    CONNECTION_STRING,
    1,
    true,
  ]);
});

it("purgeDeparted が失敗すると、定期処理も同じ error で失敗し、Pool は閉じる", async () => {
  const failure = new Error("db down");
  let pool: Pool | undefined;
  vi.mocked(purgeDeparted).mockImplementation(async () => {
    pool = currentPool();
    throw failure;
  });
  const { ctx, waited } = collectingContext();

  await expect(
    Promise.resolve(worker.scheduled?.({} as never, envWith(), ctx)),
  ).rejects.toBe(failure);
  await Promise.all(waited);

  expect([waited.length, pool?.ended]).toEqual([1, true]);
});

const fetching = async (path: string, env: Env, headers = {}) => {
  const { ctx, waited } = collectingContext();
  const response = await worker.fetch?.(
    new Request(`http://app.example${path}`, {
      headers: { Cookie: "session=opaque", ...headers },
    }) as never,
    env,
    ctx,
  );
  await Promise.all(waited);
  return { response: response as Response, waited };
};

it("Worker の fetch は Cookie を binding へ渡して session を確かめ、確かめられなければ 503 で、Sentry に 1 回報告する", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const binding = failingWith(500);

  const { response, waited } = await fetching("/api/me", envWith(binding));

  expect([response.status, waited.length]).toEqual([503, 1]);
  expect(new Headers(binding.mock.calls[0][1]?.headers).get("cookie")).toBe(
    "session=opaque",
  );
  expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      message: "taimei-auth で session を確かめられなかった",
    }),
  );
});

it("本番の入口は、本番以外の入口の観測の route に 404 を返し、x-taimei-testing-released を読まずに binding の答える公開中の機能を返す", async () => {
  const { env: flags, getBooleanDetails } = bindingAnswering(async (flag) => ({
    value: flag === "example",
  }));
  const env = {
    ...envWith(signedInHost(sessionAnswerOf(COMPANY_A))),
    ...flags,
  };

  const testing = await fetching(
    `/api/testing/feature-flags/pilot_page?companyId=${COMPANY_A}`,
    env,
  );
  expect(testing.response.status).toBe(404);
  expect(getBooleanDetails).not.toHaveBeenCalled();
  const me = await fetching("/api/me", env, {
    "x-taimei-testing-released": "pilot_page",
  });

  expect(await me.response.json()).toMatchObject({
    releasedFeatures: { example: true, pilot_page: false },
  });
});

it("Sentry が包むのは入口の handler で、渡す options は env の DSN を使い、書き込みの body を読まず、console の breadcrumb を作らない", () => {
  expect(wrapped).toBe(worker);
  expect(
    (optionsOf as (env: Env) => object)({
      ...envWith(),
      SENTRY_DSN: "https://dsn",
    }),
  ).toEqual({
    dsn: "https://dsn",
    integrations: [
      { http: { maxRequestBodySize: "none" } },
      { console: { levels: [] } },
    ],
    beforeSend: expect.any(Function),
  });
});

const pgMessage =
  'duplicate key value violates unique constraint "teams_company_id_name_key"';
const queryFailure = new DrizzleQueryError("insert into teams values ($1)", [
  "秘密のチーム名",
]);

it.each<[string, object, object]>([
  [
    "SQL の params を消し、SQL と params の無い message は残す",
    {
      exception: {
        values: [{ value: pgMessage }, { value: queryFailure.message }],
      },
    },
    {
      exception: {
        values: [
          { value: pgMessage },
          { value: "Failed query: insert into teams values ($1)" },
        ],
      },
    },
  ],
  [
    "exception の無い event はそのまま",
    { message: "boom" },
    { message: "boom" },
  ],
  [
    "message の無い失敗の値はそのまま",
    { exception: { values: [{ type: "Error" }] } },
    { exception: { values: [{ type: "Error" }] } },
  ],
])("Sentry に送る event は、%s", async (_, event, sent) => {
  const { beforeSend } = (
    optionsOf as (env: Env) => {
      beforeSend: (event: object, hint: object) => unknown;
    }
  )(envWith());

  expect(await beforeSend(event, {})).toEqual(sent);
});
