import { buildDevHomeUrl } from "@taimei-code/auth-client-non-production";
import type { ExecutionContext } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { membershipAnsweringHost } from "@/src/__tests__/fake-auth-host";
import { testEnv } from "@/src/__tests__/test-env";
import { bindingAnswering } from "@/src/__tests__/test-feature-flag-registry";
import type { Env } from "@/src/app";
import { checkMembershipsOf, SERVICE_NAME } from "@/src/auth";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import production, {
  CompanyTeamListDurableObject as ProductionDurableObject,
} from "@/src/worker";
import nonProduction, { CompanyTeamListDurableObject } from "../worker";

vi.mock("@sentry/cloudflare", () => ({
  withSentry: (_options: unknown, wrapped: unknown) => wrapped,
  captureException: vi.fn(),
  httpServerIntegration: vi.fn(),
  consoleIntegration: vi.fn(),
}));

const ORIGIN = "http://app.example.localhost:3001";
const env = { AUTH_URL: "http://auth.example.localhost:3100" } as Env;
const ctx = {} as ExecutionContext;
const COMPANY = fixtureCompanyId("non-production-worker");

const observationOf = (flag: string, query: string) =>
  new Request(`${ORIGIN}/api/testing/feature-flags/${flag}${query}`);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("本番以外の入口の GET /dev-home は、本番以外の package の buildDevHomeUrl が組む、開いた origin のトップを戻り先にした開発者ホームへ 302 で移す", async () => {
  const response = await nonProduction.fetch(
    new Request(`${ORIGIN}/dev-home`),
    env,
    ctx,
  );

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(
    buildDevHomeUrl({
      authBaseUrl: env.AUTH_URL,
      service: SERVICE_NAME,
      returnTo: `${ORIGIN}/`,
    }),
  );
});

it.each([
  [
    "ある flag",
    "pilot_page",
    { value: true, reason: "TARGETING_MATCH", variant: "on" },
    { value: true, reason: "TARGETING_MATCH" },
  ],
  [
    "無い flag",
    "my-feature",
    {
      value: false,
      reason: "ERROR",
      errorCode: "FLAG_NOT_FOUND",
      errorMessage: "flag not found",
    },
    { value: false, reason: "ERROR", errorCode: "FLAG_NOT_FOUND" },
  ],
])(
  "本番以外の入口の GET /api/testing/feature-flags/:flag は、%sを companyId の事業所と既定の値 false で binding に問い、200 で value・reason・errorCode だけを返す",
  async (_, flag, answer, observed) => {
    const { env: flags, getBooleanDetails } = bindingAnswering(
      async () => answer,
    );

    const response = await nonProduction.fetch(
      observationOf(flag, `?companyId=${COMPANY}`),
      testEnv(flags),
      ctx,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual(observed);
    expect(getBooleanDetails).toHaveBeenCalledExactlyOnceWith(flag, false, {
      companyId: COMPANY,
      targetingKey: COMPANY,
    });
  },
);

it.each([
  ["無い", ""],
  ["空の", "?companyId="],
])(
  "本番以外の入口の観測の route は、companyId が%s要求に 400 を返し、binding を呼ばない",
  async (_, query) => {
    const { env: flags, getBooleanDetails } = bindingAnswering(async () => ({
      value: true,
    }));

    const response = await nonProduction.fetch(
      observationOf("pilot_page", query),
      testEnv(flags),
      ctx,
    );

    expect(response.status).toBe(400);
    expect(getBooleanDetails).not.toHaveBeenCalled();
  },
);

it("本番以外の入口の観測の route は、事業所 id の形を見ずに companyId を binding に渡す (smoke が id の形を知らずに問える)", async () => {
  const { env: flags, getBooleanDetails } = bindingAnswering(async () => ({
    value: false,
  }));

  const response = await nonProduction.fetch(
    observationOf("pilot_page", "?companyId=staging-smoke"),
    testEnv(flags),
    ctx,
  );

  expect(response.status).toBe(200);
  expect(getBooleanDetails).toHaveBeenCalledExactlyOnceWith(
    "pilot_page",
    false,
    { companyId: "staging-smoke", targetingKey: "staging-smoke" },
  );
});

it("本番以外の入口の観測の route は、binding の失敗を off の答えに倒さず、同じ原因で失敗する", async () => {
  const failure = new Error("flagship is down");
  const { env: flags } = bindingAnswering(() => Promise.reject(failure));

  await expect(
    nonProduction.fetch(
      observationOf("pilot_page", `?companyId=${COMPANY}`),
      testEnv(flags),
      ctx,
    ),
  ).rejects.toMatchObject({ cause: failure });
});

it.each([
  ["POST", "/dev-home"],
  ["GET", "/"],
  ["POST", "/api/testing/feature-flags/pilot_page"],
  ["GET", "/api/testing/feature-flags"],
  ["GET", "/api/testing/feature-flags/"],
  ["GET", "/api/testing/feature-flags/pilot_page/extra"],
  ["GET", "/api/testing/feature-flags/pilot%20page"],
])(
  "本番以外の入口は、自分で返す GET の path でない要求 (%s %s) を本番の入口の fetch に同じ引数で渡す",
  async (method, path) => {
    const passed = new Response("production");
    const fetch = vi.spyOn(production, "fetch").mockResolvedValue(passed);
    const request = new Request(`${ORIGIN}${path}`, { method });

    const response = await nonProduction.fetch(request, env, ctx);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(request, env, ctx);
    expect(response).toBe(passed);
  },
);

it("本番以外の入口の module は default と本番の入口と同じ Durable Object の class だけを export する", async () => {
  expect(Object.keys(await import("../worker")).sort()).toEqual([
    "CompanyTeamListDurableObject",
    "default",
  ]);
  expect(CompanyTeamListDurableObject).toBe(ProductionDurableObject);
});

it("本番以外の入口の default は、本番の入口と同じ名前の handler を持ち、scheduled は本番の入口のものそのままである", () => {
  expect(Object.keys(nonProduction).sort()).toEqual(
    Object.keys(production).sort(),
  );
  expect(nonProduction.scheduled).toBe(production.scheduled);
});

it("本番以外の入口の fetch は、AUTH_SERVICE_URL を持つ env を、同じ object のまま本番の入口に渡し、本番の入口が所属を確かめると binding の fetch が呼ばれ、global の fetch は呼ばれない", async () => {
  const { fetch: authBinding, sent } = membershipAnsweringHost(() => ({
    _tag: "Deleted",
  }));
  const globalFetch = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", globalFetch);
  const withAuthServiceUrl = {
    ...env,
    AUTH: { fetch: authBinding },
    AUTH_SERVICE_URL: "http://auth.local:3100",
  };
  const outcome = Promise.withResolvers<{
    reached: Env;
    check: unknown;
  }>();
  vi.spyOn(production, "fetch").mockImplementation(async (_, reached) => {
    outcome.resolve({
      reached,
      check: await checkMembershipsOf(reached)({
        companyId: COMPANY,
        userIds: ["u_1"],
      }),
    });
    return new Response();
  });

  await nonProduction.fetch(
    new Request(`${ORIGIN}/`),
    withAuthServiceUrl as Env,
    ctx,
  );

  const { reached, check } = await outcome.promise;
  expect(reached).toBe(withAuthServiceUrl);
  expect(reached.AUTH).toBe(withAuthServiceUrl.AUTH);
  expect(check).toEqual({ _tag: "Deleted" });
  expect(sent).toEqual([["u_1"]]);
  expect(authBinding).toHaveBeenCalledOnce();
  expect(globalFetch).not.toHaveBeenCalled();
});
