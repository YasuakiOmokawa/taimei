import { Effect } from "effect";
import type { ExecutionContext } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAuthHost, sessionAnswerOf } from "@/src/__tests__/fake-auth-host";
import { collectingContext, testEnv } from "@/src/__tests__/test-env";
import { bindingAnswering } from "@/src/__tests__/test-feature-flag-registry";
import type { Env } from "@/src/app";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { ownerDb } from "@/src/services/__tests__/db/test-db";

vi.mock("@/src/feature-flag-registry", async () => ({
  FEATURE_FLAG_REGISTRY: (
    await import("@/src/__tests__/test-feature-flag-registry")
  ).TEST_FLAG_REGISTRY,
}));
vi.mock("@sentry/cloudflare", () => ({
  withSentry: (_options: unknown, wrapped: unknown) => wrapped,
  captureException: vi.fn(),
  httpServerIntegration: vi.fn(),
  consoleIntegration: vi.fn(),
}));
vi.mock("@/src/lib/purge-departed", () => ({ purgeDeparted: vi.fn() }));

const ORIGIN = "http://app.example.localhost:3001";
const AUTH_SERVICE_URL = "http://auth.local:3100/ignored-path";
const COMPANY = fixtureCompanyId("entries");

const ENTRIES = {
  local: () => import("../local-worker"),
  nonProduction: () => import("../worker"),
  staging: () => import("../staging-worker"),
  production: () => import("@/src/worker"),
};

const freshEntry = async (name: keyof typeof ENTRIES) => {
  vi.resetModules();
  const { purgeDeparted } = await import("@/src/lib/purge-departed");
  vi.mocked(purgeDeparted).mockImplementation(async ({ checkMemberships }) => {
    await checkMemberships({ companyId: COMPANY, userIds: ["u_1"] });
    return {
      deletedCompanyIds: [],
      removedAssignments: 0,
      skippedCompanyIds: [],
    };
  });
  return (await ENTRIES[name]()).default;
};

type Entry = Awaited<ReturnType<typeof freshEntry>>;

const withContext = async <T>(use: (ctx: ExecutionContext) => T) => {
  const { ctx, waited } = collectingContext();
  try {
    return await use(ctx);
  } finally {
    await Promise.allSettled(waited);
  }
};

const get = (
  entry: Entry,
  path: string,
  env: Env,
  headers: Record<string, string> = {},
  method = "GET",
) =>
  withContext((ctx) =>
    entry.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { Cookie: "session=opaque", ...headers },
      }),
      env,
      ctx,
    ),
  );

const runCron = (entry: Entry, env: Env) =>
  withContext((ctx) => entry.scheduled({}, env, ctx));

const authHost = () => {
  const asked: string[] = [];
  const answer = fakeAuthHost({
    session: () => Effect.succeed(sessionAnswerOf(COMPANY)),
    checkMemberships: ({ payload: { userIds } }) => {
      asked.push(`userIds ${userIds}`);
      return Effect.succeed({ _tag: "Deleted" });
    },
  });
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const request = new Request(input, init);
    asked.push(
      `${request.method} ${request.url} ${request.redirect} ${request.headers.get("cookie")}`,
    );
    return answer(request);
  });
  return { asked, fetch };
};

const askedAt = (origin: string) => [
  `GET ${origin}/consumer-api/session manual session=opaque`,
  `POST ${origin}/consumer-api/check-memberships manual null`,
  "userIds u_1",
];
const AT_BINDING = askedAt("https://taimei-auth");
const AT_SERVICE_URL = askedAt("http://auth.local:3100");

const envWith = (overrides: object = {}) =>
  testEnv({
    HYPERDRIVE: { connectionString: TEST_DATABASE_URL },
    CF_VERSION_METADATA: { id: "version-1" },
    ...overrides,
  });

const markDatabase = () =>
  ownerDb.execute(
    "CREATE TABLE IF NOT EXISTS non_production_database (marked_at timestamptz NOT NULL DEFAULT now())",
  );
const unmarkDatabase = () =>
  ownerDb.execute("DROP TABLE IF EXISTS non_production_database");

beforeEach(unmarkDatabase);
afterEach(async () => {
  vi.unstubAllGlobals();
  await unmarkDatabase();
});

it.each<[keyof typeof ENTRIES, string | undefined, string[], string[]]>([
  ["local", AUTH_SERVICE_URL, [], AT_SERVICE_URL],
  ["local", undefined, AT_BINDING, []],
  ["nonProduction", AUTH_SERVICE_URL, AT_BINDING, []],
  ["staging", AUTH_SERVICE_URL, AT_BINDING, []],
])(
  "%s の入口の要求と定期処理は、AUTH_SERVICE_URL が %s の時、決まった auth ホストにだけ問い合わせる",
  async (name, serviceUrl, atBinding, atServiceUrl) => {
    await markDatabase();
    const binding = authHost();
    const outside = authHost();
    vi.stubGlobal("fetch", outside.fetch);
    const env = envWith({
      AUTH: { fetch: binding.fetch },
      AUTH_SERVICE_URL: serviceUrl,
    });
    const entry = await freshEntry(name);

    expect((await get(entry, "/api/me", env)).status).toBe(200);
    await runCron(entry, env);

    expect({ binding: binding.asked, outside: outside.asked }).toEqual({
      binding: atBinding,
      outside: atServiceUrl,
    });
  },
);

it.each<
  [keyof typeof ENTRIES, string | null, { example: boolean; pilot: boolean }]
>([
  ["local", "pilot_page", { example: false, pilot: true }],
  ["local", "pilot_page, example", { example: true, pilot: true }],
  ["local", "", { example: false, pilot: false }],
  ["local", null, { example: true, pilot: true }],
  ["nonProduction", "", { example: true, pilot: true }],
  ["staging", "", { example: true, pilot: true }],
])(
  "%s の入口は、x-taimei-testing-released が %j の要求の公開の答えを決まった出どころから返す",
  async (name, listed, expected) => {
    await markDatabase();
    const host = authHost();
    vi.stubGlobal("fetch", host.fetch);
    const flags = bindingAnswering(async () => ({ value: true }));
    const entry = await freshEntry(name);

    const response = await get(
      entry,
      "/api/me",
      envWith({
        ...flags.env,
        AUTH: { fetch: host.fetch },
        AUTH_SERVICE_URL: name === "local" ? AUTH_SERVICE_URL : undefined,
      }),
      listed === null ? {} : { "x-taimei-testing-released": listed },
    );

    expect(await response.json()).toMatchObject({
      releasedFeatures: {
        example: expected.example,
        pilot_page: expected.pilot,
      },
    });
    expect(flags.getBooleanDetails.mock.calls.length > 0).toBe(
      name !== "local" || listed === null,
    );
  },
);

describe("本番以外の入口が足す GET", () => {
  const OBSERVATION = "/api/testing/feature-flags/pilot_page";

  it("/dev-home は、開いた origin のトップを戻り先にした開発者ホームへ 302 で移す", async () => {
    const entry = await freshEntry("nonProduction");

    const response = await get(entry, "/dev-home", envWith());

    expect([response.status, response.headers.get("location")]).toEqual([
      302,
      "https://auth.example/dev-home?service_name=taimei&redirect_url=http%3A%2F%2Fapp.example.localhost%3A3001%2F",
    ]);
  });

  it.each([
    [
      "pilot_page",
      COMPANY,
      { value: true, reason: "TARGETING_MATCH", variant: "on" },
      { value: true, reason: "TARGETING_MATCH" },
    ],
    [
      "my-feature",
      "staging-smoke",
      {
        value: false,
        reason: "ERROR",
        errorCode: "FLAG_NOT_FOUND",
        errorMessage: "flag not found",
      },
      { value: false, reason: "ERROR", errorCode: "FLAG_NOT_FOUND" },
    ],
  ])(
    "flag %s の観測は companyId %s の形を見ずに binding に問い、value・reason・errorCode だけを返す",
    async (flag, companyId, answer, body) => {
      const flags = bindingAnswering(async () => answer);
      const entry = await freshEntry("nonProduction");

      const response = await get(
        entry,
        `/api/testing/feature-flags/${flag}?companyId=${companyId}`,
        envWith(flags.env),
      );

      expect({
        status: response.status,
        body: await response.json(),
        asked: flags.getBooleanDetails.mock.calls,
      }).toStrictEqual({
        status: 200,
        body,
        asked: [[flag, false, { companyId, targetingKey: companyId }]],
      });
    },
  );

  it("companyId の無い観測と空の観測は 400 で、binding の失敗は off の答えにせず同じ原因で失敗する", async () => {
    const failure = new Error("flagship is down");
    const flags = bindingAnswering(() => Promise.reject(failure));
    const entry = await freshEntry("nonProduction");
    const env = envWith(flags.env);

    for (const query of ["", "?companyId="]) {
      expect((await get(entry, `${OBSERVATION}${query}`, env)).status).toBe(
        400,
      );
    }
    expect(flags.getBooleanDetails).not.toHaveBeenCalled();
    await expect(
      get(entry, `${OBSERVATION}?companyId=${COMPANY}`, env),
    ).rejects.toMatchObject({ cause: failure });
  });

  it.each([
    ["nonProduction", "POST", "/dev-home", 403],
    ["nonProduction", "POST", OBSERVATION, 403],
    ["nonProduction", "GET", `${OBSERVATION}/extra`, 404],
    ["nonProduction", "GET", "/api/testing/feature-flags/pilot%20page", 404],
    ["production", "GET", "/dev-home", 404],
    ["production", "GET", `${OBSERVATION}?companyId=x`, 404],
  ] as const)(
    "%s の入口は %s %s を足した口で受けず、本番の答え %i を返す",
    async (name, method, path, status) => {
      const flags = bindingAnswering(async () => ({ value: true }));
      const entry = await freshEntry(name);

      const response = await get(entry, path, envWith(flags.env), {}, method);

      expect(response.status).toBe(status);
      expect(flags.getBooleanDetails).not.toHaveBeenCalled();
    },
  );
});

describe("staging の入口は印の表のある DB だけを扱う", () => {
  const REFUSAL = /non_production_database[\s\S]*docs\/runbook\/staging\.md/;

  it("印の表が無い間は要求も定期処理も auth ホストに届く前に失敗し、表を作った次の要求には version の id を付けて応答する", async () => {
    const host = authHost();
    const env = envWith({ AUTH: { fetch: host.fetch } });
    const staging = await freshEntry("staging");

    await expect(get(staging, "/api/me", env)).rejects.toThrow(REFUSAL);
    await expect(runCron(staging, env)).rejects.toThrow(REFUSAL);
    expect(host.asked).toEqual([]);
    await markDatabase();
    const response = await get(staging, "/dev-home", env);

    expect([
      response.status,
      response.headers.get("Taimei-Staging-Version"),
    ]).toEqual([302, "version-1"]);
  });

  it("同時に来た要求は印を別々に確かめ、一度確かめた後は確かめ直さない", async () => {
    await markDatabase();
    const staging = await freshEntry("staging");
    const unreachable = envWith({
      HYPERDRIVE: {
        connectionString: "postgresql://postgres@127.0.0.1:1/none",
      },
    });

    const [failed, served] = await Promise.allSettled([
      get(staging, "/dev-home", unreachable),
      get(staging, "/dev-home", envWith()),
    ]);
    await unmarkDatabase();
    const later = await get(staging, "/dev-home", envWith());

    expect([failed.status, served.status, later.status]).toEqual([
      "rejected",
      "fulfilled",
      302,
    ]);
  });
});

it.each(["local", "nonProduction", "staging"] as const)(
  "%s の入口の module は、本番と同じ名前の handler と Durable Object の class だけを export する (ほかの値を export すると workerd が起動しない)",
  async (name) => {
    const entry = await ENTRIES[name]();
    const production = await ENTRIES.production();

    expect(Object.keys(entry).sort()).toEqual([
      "CompanyTeamListDurableObject",
      "default",
    ]);
    expect(entry.CompanyTeamListDurableObject).toBe(
      production.CompanyTeamListDurableObject,
    );
    expect(Object.keys(entry.default).sort()).toEqual(
      Object.keys(production.default).sort(),
    );
  },
);
