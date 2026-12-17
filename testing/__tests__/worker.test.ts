// biome-ignore lint/style/noRestrictedImports: 本番以外の入口が移す先の開発者ホームの URL を組む
import { buildDevHomeUrl } from "@taimei-code/auth-client-non-production";
import type { ExecutionContext } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { membershipAnsweringHost } from "@/src/__tests__/fake-auth-host";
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
  ["POST", "/dev-home"],
  ["GET", "/"],
])(
  "本番以外の入口は、GET /dev-home 以外の要求 (%s %s) を本番の入口の fetch に同じ引数で渡す",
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
  const COMPANY = fixtureCompanyId("non-production-worker");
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
