import { inspect } from "node:util";
import { evalStack } from "alchemy/EvalStack";
import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { expectedWorkerSettings, stageOf, type WorkerBinding } from "../stages";

const IMPORTING_THE_DEFINITION_ON_CI_TAKES_ABOUT_5_SECONDS_TIMEOUT_MS = 30_000;
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const evaluate = async (stage: string) => {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", ACCOUNT_ID);
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "unused");
  vi.stubGlobal("fetch", () => {
    throw new Error("定義の評価は Cloudflare に問い合わせない");
  });
  const { default: definition } = await import("../alchemy.run");
  return Effect.runPromise(
    // @ts-expect-error evalStack の型は、評価だけでは使わない service (State など) も要ると言う
    evalStack(definition, (stack) => Effect.succeed(stack), { stage }),
  );
};

const accessPolicies = [
  { decision: "allow", include: [{ cloudflareAccountMember: ACCOUNT_ID }] },
  { decision: "non_identity", include: ["anyValidServiceToken"] },
];

const ADDED_OUTSIDE_ENV = ["assets", "secret_text"];

const PER_STAGE = [
  {
    stage: "staging",
    name: "taimei-staging",
    main: "./bundle/staging-worker.js",
    servedAt: {
      workersDev: { enabled: true, previewsEnabled: false },
      access: {
        name: "taimei-staging",
        previews: false,
        policies: accessPolicies,
      },
    },
    accessResource: {
      "App/Access": {
        Type: "Cloudflare.Access.Application",
        RemovalPolicy: "destroy",
        Props: {
          type: "self_hosted",
          name: "taimei-staging",
          policies: accessPolicies,
        },
      },
    },
    authUrl: "https://taimei-auth-staging.taimei-staging.workers.dev",
    authWorker: "taimei-auth-staging",
  },
  {
    stage: "production",
    name: "taimei",
    main: "./bundle/worker.js",
    servedAt: {
      domain: "app.taimei-code.com",
      workersDev: { enabled: false, previewsEnabled: false },
    },
    accessResource: {},
    authUrl: "https://auth.taimei-code.com",
    authWorker: "taimei-auth",
  },
] as const;

it.each(PER_STAGE)(
  "$stage の定義を評価すると決まった資源だけができ、binding は drift の検出が期待するものと同じになる (flag は dashboard で足すので app だけを作り、定義から外しても app は消えない)",
  { timeout: IMPORTING_THE_DEFINITION_ON_CI_TAKES_ABOUT_5_SECONDS_TIMEOUT_MS },
  async (expected) => {
    const { resources, bindings } = await evaluate(expected.stage);
    const workerBindings = (bindings.App ?? []).flatMap(
      ({ data }) => data.bindings,
    );
    const declared = Object.fromEntries(
      Object.entries(resources).map(([id, { Type, RemovalPolicy, Props }]) => {
        const { env: _, ...props } = Props;
        return [id, { Type, RemovalPolicy, Props: props }];
      }),
    );

    expect({
      resources: declared,
      bindings: workerBindings.map((binding) => ({
        ...binding,
        ...("id" in binding && { id: inspect(binding.id) }),
        ...("appId" in binding && { appId: inspect(binding.appId) }),
      })),
    }).toEqual({
      resources: {
        App: {
          Type: "Cloudflare.Worker",
          RemovalPolicy: "destroy",
          Props: {
            name: expected.name,
            main: expected.main,
            bundle: false,
            isExternal: true,
            assets: {
              directory: "./web/dist",
              notFoundHandling: "single-page-application",
              runWorkerFirst: ["/api/*", "/auth", "/auth/*", "/dev-home"],
            },
            compatibility: { date: "2026-06-18", flags: ["nodejs_compat"] },
            crons: ["17 * * * *"],
            observability: {
              enabled: true,
              logs: { enabled: true, invocationLogs: true },
            },
            ...expected.servedAt,
          },
        },
        FeatureFlags: {
          Type: "Cloudflare.Flagship.App",
          RemovalPolicy: "retain",
          Props: { name: expected.name },
        },
        ...expected.accessResource,
      },
      bindings: [
        {
          type: "durable_object_namespace",
          name: "COMPANY_TEAM_LIST",
          className: "CompanyTeamListDurableObject",
        },
        { type: "version_metadata", name: "CF_VERSION_METADATA" },
        {
          type: "hyperdrive",
          name: "HYPERDRIVE",
          id: expect.stringContaining("hyperdriveId"),
        },
        { type: "flagship", name: "FLAGS", appId: "FeatureFlags.appId" },
        { type: "plain_text", name: "AUTH_URL", text: expected.authUrl },
        {
          type: "service",
          name: "AUTH",
          service: expected.authWorker,
          entrypoint: "ConsumerEntrypoint",
        },
      ],
    });
    const byName = (a: WorkerBinding, b: WorkerBinding) =>
      a.name.localeCompare(b.name);
    expect(
      workerBindings
        .map(({ name, type, service, entrypoint }) => ({
          name,
          type,
          ...(type === "service" && { service, entrypoint }),
        }))
        .toSorted(byName),
    ).toEqual(
      expectedWorkerSettings(stageOf(expected.stage))
        .bindings.filter(({ type }) => !ADDED_OUTSIDE_ENV.includes(type))
        .toSorted(byName),
    );
  },
);
