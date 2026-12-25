import { CONSUMER_API_PATH } from "@taimei-code/auth-client/consumer-api";
import { Effect } from "effect";
import type { ExecutionContext } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type fakeAuthHost,
  membershipAnsweringHost,
  sessionAnswerOf,
  signedInHost,
} from "@/src/__tests__/fake-auth-host";
import { testEnv } from "@/src/__tests__/test-env";
import {
  ALL_UNRELEASED,
  bindingAnswering,
  TEST_FLAG_REGISTRY,
} from "@/src/__tests__/test-feature-flag-registry";
import type { Env } from "@/src/app";
import { checkMembershipsOf, sessionOf } from "@/src/auth";
import { releasedFeatures } from "@/src/feature-flags";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import production, {
  CompanyTeamListDurableObject as ProductionDurableObject,
} from "@/src/worker";
import local, { CompanyTeamListDurableObject } from "../local-worker";
import nonProduction from "../worker";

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

const ORIGIN = "http://app.example.localhost:3001";
const env = { AUTH_URL: "http://auth.example.localhost:3100" } as Env;
const ctx = {} as ExecutionContext;
const ctxWaiting = { waitUntil: () => {} } as unknown as ExecutionContext;

const AUTH_SERVICE_URL = "http://auth.local:3100";
const COMPANY = fixtureCompanyId("local-worker");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type FakeFetch = ReturnType<typeof fakeAuthHost>;

type LocalEnv = Parameters<typeof local.fetch>[1];

type Passed = { readonly subject: unknown; readonly ctx: ExecutionContext };

type Use<T> = (reached: Env, passed: Passed) => Promise<T>;

type ThroughNonProductionEntry = <T>(
  env: LocalEnv,
  use: Use<T>,
  request?: Request,
) => Promise<T>;

const subjectOf = { fetch: new Request(`${ORIGIN}/`), scheduled: {} };

const throughNonProductionEntry: Record<
  "fetch" | "scheduled",
  ThroughNonProductionEntry
> = {
  fetch: async <T>(
    env: LocalEnv,
    use: Use<T>,
    request: Request = subjectOf.fetch,
  ) => {
    const outcome = Promise.withResolvers<T>();
    const spy = vi
      .spyOn(nonProduction, "fetch")
      .mockImplementation(async (request, reached, passedCtx) => {
        outcome.resolve(
          await use(reached, { subject: request, ctx: passedCtx }),
        );
        return new Response();
      });
    await local.fetch(request, env, ctx);
    expect(spy).toHaveBeenCalledOnce();
    return outcome.promise;
  },
  scheduled: async <T>(env: LocalEnv, use: Use<T>) => {
    const outcome = Promise.withResolvers<T>();
    const spy = vi
      .spyOn(nonProduction, "scheduled")
      .mockImplementation(async (controller, reached, passedCtx) => {
        outcome.resolve(
          await use(reached, { subject: controller, ctx: passedCtx }),
        );
      });
    await local.scheduled(subjectOf.scheduled, env, ctx);
    expect(spy).toHaveBeenCalledOnce();
    return outcome.promise;
  },
};

const envWith = (authBinding: typeof fetch) => ({
  ...env,
  AUTH: { fetch: authBinding },
  AUTH_SERVICE_URL,
});

const requestReleasing = (listed: string) =>
  new Request(`${ORIGIN}/api/me`, {
    headers: { "x-taimei-testing-released": listed },
  });

const releasedBy = (reached: Env) =>
  Effect.runPromise(releasedFeatures(TEST_FLAG_REGISTRY, reached, COMPANY));

const sentRequestOf = (globalFetch: FakeFetch) => {
  expect(globalFetch).toHaveBeenCalledOnce();
  const [[sent]] = globalFetch.mock.calls;
  return new Request(sent);
};

it("手元の入口の module は default と本番の入口と同じ Durable Object の class だけを export する", async () => {
  expect(Object.keys(await import("../local-worker")).sort()).toEqual([
    "CompanyTeamListDurableObject",
    "default",
  ]);
  expect(CompanyTeamListDurableObject).toBe(ProductionDurableObject);
});

it("手元の入口の default は、本番の入口と同じ名前の handler を持つ", () => {
  expect(Object.keys(local).sort()).toEqual(Object.keys(production).sort());
});

it.each(["fetch", "scheduled"] as const)(
  "手元の入口の %s は、AUTH_SERVICE_URL が無い env を、x-taimei-testing-released も無ければ同じ object のまま、受けた request か controller と ctx と一緒に本番以外の入口に渡す",
  async (handler) => {
    const passed = await throughNonProductionEntry[handler](
      env,
      async (reached, called) => ({ reached, ...called }),
    );

    expect(passed.reached).toBe(env);
    expect(passed.subject).toBe(subjectOf[handler]);
    expect(passed.ctx).toBe(ctx);
  },
);

describe.each(["fetch", "scheduled"] as const)(
  "手元の入口の %s が AUTH_SERVICE_URL を持つ env を受けた時",
  (handler) => {
    it("本番以外の入口に渡った env で session を確かめると、global の fetch がその URL の契約の session の path へ、Cookie と redirect: manual で届き、binding は呼ばれない", async () => {
      const globalFetch = signedInHost(sessionAnswerOf(COMPANY));
      vi.stubGlobal("fetch", globalFetch);
      const authBinding = vi.fn<typeof fetch>();

      await throughNonProductionEntry[handler](
        envWith(authBinding),
        async (reached) => {
          const verdict = await sessionOf(reached, "a=1; session=opaque");
          expect(verdict._tag).toBe("SignedIn");
        },
      );

      const sent = sentRequestOf(globalFetch);
      expect(sent.url).toBe(`${AUTH_SERVICE_URL}${CONSUMER_API_PATH}/session`);
      expect(sent.redirect).toBe("manual");
      expect(sent.headers.get("cookie")).toBe("a=1; session=opaque");
      expect(authBinding).not.toHaveBeenCalled();
    });
  },
);

describe("AUTH_SERVICE_URL を持つ env を受けた時に本番以外の入口へ渡る AUTH.fetch", () => {
  const reachedAuthFetch = async () => {
    const globalFetch = vi.fn<typeof fetch>(async () => new Response());
    vi.stubGlobal("fetch", globalFetch);
    const authFetch = await throughNonProductionEntry.fetch(
      {
        ...env,
        AUTH: { fetch: vi.fn<typeof fetch>() },
        AUTH_SERVICE_URL: `${AUTH_SERVICE_URL}/ignored-path`,
      },
      async (reached) => reached.AUTH.fetch,
    );
    return { globalFetch, authFetch };
  };

  const target = "https://taimei-auth/consumer-api/x?a=1&b=2";
  const init = {
    method: "PUT",
    headers: { "x-key": "v" },
    body: "payload",
    redirect: "manual",
  } as const;

  it.each<[string, () => Parameters<typeof fetch>]>([
    ["文字列", () => [target, init]],
    ["URL", () => [new URL(target), init]],
    ["Request", () => [new Request(target, init)]],
  ])(
    "要求先が %s でも、origin だけを AUTH_SERVICE_URL の origin に替え、path と query と method と header と body と redirect はそのまま global の fetch へ Request で渡す",
    async (_, argumentsOf) => {
      const { globalFetch, authFetch } = await reachedAuthFetch();

      await authFetch(...argumentsOf());

      const sent = sentRequestOf(globalFetch);
      expect(sent.url).toBe(`${AUTH_SERVICE_URL}/consumer-api/x?a=1&b=2`);
      expect(sent.method).toBe("PUT");
      expect(sent.headers.get("x-key")).toBe("v");
      expect(sent.redirect).toBe("manual");
      expect(await sent.text()).toBe("payload");
    },
  );
});

it("手元の入口の fetch が AUTH_SERVICE_URL を持つ env を受けた時、本番以外の入口に渡った env で所属を確かめると、POST の body を保って、その URL の契約の check-memberships の path へ届き、binding は呼ばれない", async () => {
  const { fetch: globalFetch, sent } = membershipAnsweringHost(() => ({
    _tag: "Deleted",
  }));
  vi.stubGlobal("fetch", globalFetch);
  const authBinding = vi.fn<typeof fetch>();

  await throughNonProductionEntry.fetch(
    envWith(authBinding),
    async (reached) => {
      const check = await checkMembershipsOf(reached)({
        companyId: COMPANY,
        userIds: ["u_1", "u_2"],
      });
      expect(check).toEqual({ _tag: "Deleted" });
    },
  );

  expect(globalFetch).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      url: `${AUTH_SERVICE_URL}${CONSUMER_API_PATH}/check-memberships`,
      method: "POST",
      redirect: "manual",
    }),
  );
  expect(sent).toEqual([["u_1", "u_2"]]);
  expect(authBinding).not.toHaveBeenCalled();
});

it.each([
  ["1 つの名前", "pilot_page", { example: false, pilot_page: true }],
  [
    "comma と空白で並べた名前",
    "pilot_page, example",
    { example: true, pilot_page: true },
  ],
  ["空の値", "", ALL_UNRELEASED],
])(
  "手元の入口の fetch が x-taimei-testing-released に%sを持つ要求を受けた時、本番以外の入口に渡る env で評価すると載った flag だけ true で、受けた env の FLAGS は呼ばれず、ほかの欄は変わらない",
  async (_, listed, expected) => {
    const { env: flags, getBooleanDetails } = bindingAnswering(async () => ({
      value: true,
    }));
    const received = testEnv(flags);

    await throughNonProductionEntry.fetch(
      received,
      async (reached) => {
        expect(await releasedBy(reached)).toEqual(expected);
        expect({ ...reached, FLAGS: received.FLAGS }).toEqual(received);
      },
      requestReleasing(listed),
    );

    expect(getBooleanDetails).not.toHaveBeenCalled();
  },
);

it("手元の入口の fetch が AUTH_SERVICE_URL を持つ env と x-taimei-testing-released を持つ要求を受けた時、本番以外の入口に渡る env は AUTH と FLAGS の両方を差し替えている", async () => {
  vi.stubGlobal("fetch", signedInHost(sessionAnswerOf(COMPANY)));
  const authBinding = vi.fn<typeof fetch>();
  const { env: flags, getBooleanDetails } = bindingAnswering(async () => ({
    value: false,
  }));

  await throughNonProductionEntry.fetch(
    { ...envWith(authBinding), ...flags },
    async (reached) => {
      const verdict = await sessionOf(reached, "session=opaque");
      expect(verdict._tag).toBe("SignedIn");
      expect(await releasedBy(reached)).toEqual({
        example: false,
        pilot_page: true,
      });
    },
    requestReleasing("pilot_page"),
  );

  expect(authBinding).not.toHaveBeenCalled();
  expect(getBooleanDetails).not.toHaveBeenCalled();
});

it.each([
  ["pilot_page を載せた x-taimei-testing-released", true],
  ["空の x-taimei-testing-released", false],
])(
  "%s を付けた手元の GET /api/me は、releasedFeatures.pilot_page に %s を返す",
  async (_, released) => {
    const response = await local.fetch(
      new Request(`${ORIGIN}/api/me`, {
        headers: {
          Cookie: "session=opaque",
          "x-taimei-testing-released": released ? "pilot_page" : "",
        },
      }),
      testEnv({ AUTH: { fetch: signedInHost(sessionAnswerOf(COMPANY)) } }),
      ctxWaiting,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      releasedFeatures: { example: false, pilot_page: released },
    });
  },
);

it("x-taimei-testing-released の無い手元の GET /api/me は、受けた env の FLAGS の答えを返す (wrangler の Local Explorer で切り替えられる)", async () => {
  const { env: flags } = bindingAnswering(async () => ({ value: true }));

  const response = await local.fetch(
    new Request(`${ORIGIN}/api/me`, { headers: { Cookie: "session=opaque" } }),
    testEnv({
      ...flags,
      AUTH: { fetch: signedInHost(sessionAnswerOf(COMPANY)) },
    }),
    ctxWaiting,
  );

  expect(await response.json()).toMatchObject({
    releasedFeatures: { example: true, pilot_page: true },
  });
});
