import { basename } from "node:path";
import { Match } from "effect";
import type { Env } from "../src/app";
import { readWranglerConfig, type WranglerConfig } from "./wrangler-config";

type BindingKind =
  | "hyperdrive"
  | "durable_object_namespace"
  | "version_metadata"
  | "service"
  | "plain_text"
  | "secret";

const AUTH_SERVICE_BINDING = "AUTH";

const ENV_BINDINGS = {
  HYPERDRIVE: "hyperdrive",
  COMPANY_TEAM_LIST: "durable_object_namespace",
  CF_VERSION_METADATA: "version_metadata",
  [AUTH_SERVICE_BINDING]: "service",
  AUTH_URL: "plain_text",
  AUTH_SERVICE_KEY: "secret",
  SENTRY_DSN: "secret",
} as const satisfies Record<keyof Env, BindingKind>;

type EnvBindingOf<Kind extends BindingKind> = {
  [Name in keyof typeof ENV_BINDINGS]: (typeof ENV_BINDINGS)[Name] extends Kind
    ? Name
    : never;
}[keyof typeof ENV_BINDINGS];

const envBindingsOf = <Kind extends BindingKind>(kind: Kind) =>
  Object.entries(ENV_BINDINGS)
    .filter(([, declared]) => declared === kind)
    .map(([name]) => name) as EnvBindingOf<Kind>[];

export type DurableObjectBindingName = EnvBindingOf<"durable_object_namespace">;

const KINDS_BOUND_OUTSIDE_DEFINITION_ENV = [
  "service",
  "secret",
] as const satisfies readonly BindingKind[];

export type DefinitionEnvBindings = Record<
  EnvBindingOf<
    Exclude<BindingKind, (typeof KINDS_BOUND_OUTSIDE_DEFINITION_ENV)[number]>
  >,
  unknown
>;

type ProductionEntry = WranglerConfig["main"];

const NON_PRODUCTION_ENTRY = "testing/staging-worker.ts";

type ServedAt =
  | {
      readonly _tag: "customDomain";
      readonly domain: string;
      readonly entry: ProductionEntry;
    }
  | { readonly _tag: "workersDevBehindAccess" };

type StageSecrets = {
  readonly bound: Readonly<Record<EnvBindingOf<"secret">, boolean>>;
};

type StageVars = Readonly<Record<EnvBindingOf<"plain_text">, string>>;

export type StageConfig = {
  readonly workerName: string;
  readonly hyperdriveName: string;
  readonly authWorkerName: string;
  readonly authEntrypoint: WranglerConfig["services"][number]["entrypoint"];
  readonly servedAt: ServedAt;
  readonly secrets: StageSecrets;
  readonly vars: StageVars;
};

export const entryOf = ({ servedAt }: StageConfig): string =>
  Match.valueTags(servedAt, {
    customDomain: ({ entry }) => entry,
    workersDevBehindAccess: () => NON_PRODUCTION_ENTRY,
  });

const secretTypeOf = ({ servedAt }: StageConfig) =>
  Match.valueTags(servedAt, {
    customDomain: () => "secret_text" as const,
    workersDevBehindAccess: () => "secrets_store_secret" as const,
  });

const WORKERS_DEV_SUBDOMAIN = "taimei-staging";

const workersDevUrl = (workerName: string) =>
  `https://${workerName}.${WORKERS_DEV_SUBDOMAIN}.workers.dev`;

const authServiceOf = (config: WranglerConfig) => {
  const auth = config.services.find(
    ({ binding }) => binding === AUTH_SERVICE_BINDING,
  );
  if (auth)
    return { authWorkerName: auth.service, authEntrypoint: auth.entrypoint };
  throw new Error(
    `wrangler.jsonc の services に binding ${AUTH_SERVICE_BINDING} が無い`,
  );
};

const customDomainOf = (config: WranglerConfig) => {
  const domains = config.routes.filter(({ custom_domain }) => custom_domain);
  const [only] = domains;
  if (only && domains.length === 1) return only.pattern;
  throw new Error(
    `wrangler.jsonc の routes の custom domain は 1 つにする (今は ${domains.length} 個)`,
  );
};

const isStageVars = (
  vars: Readonly<Record<string, string>>,
): vars is StageVars =>
  Object.keys(vars).sort().join() === envBindingsOf("plain_text").sort().join();

const stageVarsOf = (config: WranglerConfig): StageVars => {
  if (isStageVars(config.vars)) return config.vars;
  throw new Error(
    `wrangler.jsonc の vars は ${envBindingsOf("plain_text").join("・")} だけにする (今は ${Object.keys(config.vars).join("・")})。足す binding は src/app.ts の Env と infra/stages.ts の ENV_BINDINGS にも足す`,
  );
};

export const productionStageOf = (config: WranglerConfig): StageConfig => ({
  workerName: config.name,
  hyperdriveName: "taimei",
  ...authServiceOf(config),
  servedAt: {
    _tag: "customDomain",
    domain: customDomainOf(config),
    entry: config.main,
  },
  secrets: { bound: { AUTH_SERVICE_KEY: true, SENTRY_DSN: true } },
  vars: stageVarsOf(config),
});

const STAGING_AUTH_WORKER_NAME = "taimei-auth-staging";

const productionStage = productionStageOf(readWranglerConfig());

type StageName = "staging" | "production";

export const STAGES: Readonly<Record<StageName, StageConfig>> = {
  staging: {
    workerName: "taimei-staging",
    hyperdriveName: "taimei-staging",
    authWorkerName: STAGING_AUTH_WORKER_NAME,
    authEntrypoint: productionStage.authEntrypoint,
    servedAt: { _tag: "workersDevBehindAccess" },
    secrets: { bound: { AUTH_SERVICE_KEY: true, SENTRY_DSN: false } },
    vars: { AUTH_URL: workersDevUrl(STAGING_AUTH_WORKER_NAME) },
  },
  production: productionStage,
};

export const STATE_STORE_WORKER_NAME = "alchemy-state-store-taimei";

export const WORKER_OBSERVABILITY = {
  enabled: true,
  logs: { enabled: true, invocationLogs: true },
} as const;

const urlOf = ({ servedAt, workerName }: StageConfig) =>
  Match.valueTags(servedAt, {
    customDomain: ({ domain }) => `https://${domain}`,
    workersDevBehindAccess: () => workersDevUrl(workerName),
  });

export const bundleMainOf = (entry: string) =>
  `./bundle/${basename(entry, ".ts")}.js`;

export const stageOutputs = (stage: StageConfig) =>
  [
    `worker_name=${stage.workerName}`,
    `url=${urlOf(stage)}`,
    `auth_url=${stage.vars.AUTH_URL}`,
    `entry=${entryOf(stage)}`,
  ].join("\n");

export type WorkerBinding = {
  readonly name: string;
  readonly type: string;
  readonly service?: string;
  readonly entrypoint?: string | null;
};

export const boundSecretsOf = ({ secrets }: StageConfig) =>
  envBindingsOf("secret").filter((name) => secrets.bound[name]);

export const serviceBindingsOf = (
  stage: StageConfig,
): Record<
  EnvBindingOf<"service">,
  {
    readonly type: "service";
    readonly name: EnvBindingOf<"service">;
    readonly service: string;
    readonly entrypoint: StageConfig["authEntrypoint"];
  }
> => ({
  [AUTH_SERVICE_BINDING]: {
    type: "service",
    name: AUTH_SERVICE_BINDING,
    service: stage.authWorkerName,
    entrypoint: stage.authEntrypoint,
  },
});

const expectedBindings = (stage: StageConfig): WorkerBinding[] => [
  { name: "ASSETS", type: "assets" },
  ...Object.entries(ENV_BINDINGS)
    .filter(
      ([, kind]) =>
        !KINDS_BOUND_OUTSIDE_DEFINITION_ENV.some((outside) => outside === kind),
    )
    .map(([name, type]) => ({ name, type })),
  ...Object.values(serviceBindingsOf(stage)),
  ...boundSecretsOf(stage).map((name) => ({
    name,
    type: secretTypeOf(stage),
  })),
];

export type WorkerSettings = {
  readonly bindings: readonly WorkerBinding[];
  readonly workersDev: boolean;
  readonly observability: boolean;
};

export const expectedWorkerSettings = (stage: StageConfig): WorkerSettings => ({
  bindings: expectedBindings(stage),
  workersDev: Match.valueTags(stage.servedAt, {
    customDomain: () => false,
    workersDevBehindAccess: () => true,
  }),
  observability: WORKER_OBSERVABILITY.enabled,
});

const isStageName = (name: string): name is StageName =>
  Object.hasOwn(STAGES, name);

export const parseStage = (name: string): StageName => {
  if (isStageName(name)) return name;
  throw new Error(
    `stage "${name}" は infra/stages.ts の表に無い (${Object.keys(STAGES).join(" / ")})`,
  );
};

export const stageOf = (name: string): StageConfig => STAGES[parseStage(name)];

export const parseAccountId = (value: string | undefined): string => {
  if (value) return value;
  throw new Error(
    "CLOUDFLARE_ACCOUNT_ID が無い (Cloudflare の API の宛先と、Access の開発者の policy のメンバーの範囲に使う)",
  );
};
