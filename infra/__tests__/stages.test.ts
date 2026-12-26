import { expect, expectTypeOf, it } from "vitest";
import type { Env } from "../../src/app";
import {
  type BindingKindsOf,
  type EnvBindingKinds,
  expectedWorkerSettings,
  parseAccountId,
  parseStage,
  productionStageOf,
  STAGES,
  STATE_STORE_WORKER_NAME,
  type StageConfig,
  stageOutputs,
} from "../stages";
import { readWranglerConfig, readWranglerJson } from "../wrangler-config";

it("Hyperdrive の名前、workflow が読む値、drift の検出が期待する Worker の設定は stage ごとに決まり、本番は custom domain だけで出して、staging は secret を持たない (ほかの binding は definition.test.ts が定義と突き合わせる)", () => {
  expect(
    Object.fromEntries(
      Object.entries(STAGES).map(([name, stage]) => [
        name,
        {
          hyperdrive: stage.hyperdriveName,
          outputs: stageOutputs(stage).split("\n"),
          ...expectedWorkerSettings(stage),
          bindings: expectedWorkerSettings(stage)
            .bindings.filter(({ type }) =>
              ["assets", "secret_text"].includes(type),
            )
            .map(({ name }) => name),
        },
      ]),
    ),
  ).toEqual({
    staging: {
      hyperdrive: "taimei-staging",
      outputs: [
        "worker_name=taimei-staging",
        "url=https://taimei-staging.taimei-staging.workers.dev",
        "auth_url=https://taimei-auth-staging.taimei-staging.workers.dev",
        "entry=testing/staging-worker.ts",
      ],
      bindings: ["ASSETS"],
      workersDev: true,
      observability: true,
    },
    production: {
      hyperdrive: "taimei",
      outputs: [
        "worker_name=taimei",
        "url=https://app.taimei-code.com",
        "auth_url=https://auth.taimei-code.com",
        "entry=src/worker.ts",
      ],
      bindings: ["ASSETS", "SENTRY_DSN"],
      workersDev: false,
      observability: true,
    },
  });
});

it("本番以外の stage は、本番の Worker と auth を名指せない", () => {
  const named = Object.entries(STAGES)
    .filter(([name]) => name !== "production")
    .flatMap(([, stage]) => [stage.workerName, stage.authWorkerName]);

  expect(named).not.toContain("taimei");
  expect(named).not.toContain("taimei-auth");
});

it("state の置き場の Worker 名は、alchemy beta.84 が name の taimei から作った名前のままにする (変えると既存の state を見失い、全資源を作り直そうとする)", () => {
  expect(STATE_STORE_WORKER_NAME).toBe("alchemy-state-store-taimei");
});

it("本番の表は渡した wrangler の設定から導き、custom domain がちょうど 1 つでないと作れない", () => {
  const config = readWranglerConfig();
  const route = (pattern: string, custom_domain = true) => ({
    pattern,
    custom_domain,
  });

  expect(
    productionStageOf({
      ...config,
      name: "other",
      routes: [route("b.example.com/*", false), route("a.example.com")],
    }),
  ).toMatchObject({
    workerName: "other",
    servedAt: { domain: "a.example.com", entry: "src/worker.ts" },
  });
  for (const routes of [[], [route("a.example"), route("b.example")]]) {
    expect(() => productionStageOf({ ...config, routes })).toThrow(
      "custom domain は 1 つ",
    );
  }
});

it("wrangler.jsonc は定義が扱う設定だけを持ち、workers.dev と preview の URL では出さない (足した binding や設定は定義が宣言しないまま本番で欠ける。DO の migration の改名と削除は alchemy が読まず、本番の DO を作り直す)", () => {
  const config = readWranglerJson() as Record<string, unknown> & {
    migrations: object[];
  };

  expect(Object.keys(config).sort()).toEqual([
    "assets",
    "compatibility_date",
    "compatibility_flags",
    "durable_objects",
    "flagship",
    "hyperdrive",
    "main",
    "migrations",
    "name",
    "preview_urls",
    "routes",
    "services",
    "triggers",
    "vars",
    "version_metadata",
    "workers_dev",
  ]);
  expect(config).toMatchObject({ workers_dev: false, preview_urls: false });
  expect(config.flagship).toEqual([{ binding: "FLAGS" }]);
  for (const migration of config.migrations) {
    expect(Object.keys(migration).sort()).toEqual([
      "new_sqlite_classes",
      "tag",
    ]);
  }
});

it("IaC の CLI の入力は、表に無い stage と空のアカウント ID で止まり、ほかは渡した値のまま通る", () => {
  for (const name of ["", "Staging", "Production"]) {
    expect(() => parseStage(name)).toThrow("表に無い");
  }
  for (const value of [undefined, ""]) {
    expect(() => parseAccountId(value)).toThrow("CLOUDFLARE_ACCOUNT_ID");
  }
  expect(["staging", "production"].map(parseStage)).toEqual([
    "staging",
    "production",
  ]);
  expect(parseAccountId("0123456789abcdef")).toBe("0123456789abcdef");
});

it("stage の表は本番の入口と配信のされ方を組でだけ書け、Env の必須の値は secret にできない (staging は secret を持たないので undefined になる)", () => {
  const otherEntry: StageConfig = {
    ...STAGES.production,
    // @ts-expect-error 入口は配信のされ方の形が持ち、custom domain の入口は wrangler.jsonc の main だけ
    entry: "testing/staging-worker.ts",
  };
  const handWrittenEntry: StageConfig["servedAt"] = {
    _tag: "customDomain",
    domain: "a.example.com",
    // @ts-expect-error 本番の入口は productionStageOf が wrangler.jsonc の main から作る
    entry: "testing/staging-worker.ts",
  };
  const entryBehindAccess: StageConfig["servedAt"] = {
    _tag: "workersDevBehindAccess",
    // @ts-expect-error Access の後ろの入口は本番以外の入口に決まる
    entry: "src/worker.ts",
  };
  const requiredSecret: BindingKindsOf<{
    readonly REQUIRED: string;
    readonly OPTIONAL?: string;
  }> = {
    // @ts-expect-error 必須の値を secret にすると、staging で undefined になる
    REQUIRED: "secret",
    OPTIONAL: "secret",
  };

  expectTypeOf<EnvBindingKinds>().toExtend<BindingKindsOf<Env>>();
  expect([
    otherEntry,
    handWrittenEntry,
    entryBehindAccess,
    requiredSecret,
  ]).toHaveLength(4);
});
