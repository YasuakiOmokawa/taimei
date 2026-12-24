import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { Env } from "../../src/app";
import { FEATURE_FLAGS_BINDING } from "../../src/feature-flags";
import {
  type BindingKindsOf,
  bundleMainOf,
  type EnvBindingKinds,
  expectedWorkerSettings,
  parseAccountId,
  parseStage,
  productionStageOf,
  STAGES,
  STATE_STORE_WORKER_NAME,
  type StageConfig,
  serviceBindingsOf,
  stageOutputs,
} from "../stages";
import { readWranglerConfig, readWranglerJson } from "../wrangler-config";

const production = readWranglerConfig();

const nonProductionStages = Object.entries(STAGES).filter(
  ([name]) => name !== "production",
);

describe("本番以外の stage は、本番の Worker と auth を名指せない", () => {
  it.each(nonProductionStages)(
    "%s の Worker の名前は本番の Worker の名前と違う",
    (_, stage) => {
      expect(stage.workerName).not.toBe(production.name);
    },
  );

  it.each(nonProductionStages)(
    "%s の auth の Worker の名前は、本番の Service Binding の先と違う",
    (_, stage) => {
      expect(production.services.map(({ service }) => service)).not.toContain(
        stage.authWorkerName,
      );
    },
  );

  it.each(nonProductionStages)(
    "%s の vars の key は wrangler.jsonc の vars の key と同じ (stage ごとに変数を足さない)",
    (_, stage) => {
      expect(Object.keys(stage.vars).sort()).toEqual(
        Object.keys(production.vars).sort(),
      );
    },
  );

  it("staging の AUTH_URL は taimei-auth の staging の workers.dev の URL", () => {
    expect(STAGES.staging.vars.AUTH_URL).toBe(
      "https://taimei-auth-staging.taimei-staging.workers.dev",
    );
  });
});

describe("本番の表は wrangler.jsonc から導き、値を写さない", () => {
  it("Worker の名前・入口・custom domain・auth の Worker の名前と entrypoint・vars は wrangler.jsonc と同じ", () => {
    expect(STAGES.production).toMatchObject({
      workerName: production.name,
      servedAt: {
        _tag: "customDomain",
        domain: production.routes[0]?.pattern,
        entry: production.main,
      },
      authWorkerName: production.services.find(
        ({ binding }) => binding === "AUTH",
      )?.service,
      authEntrypoint: production.services.find(
        ({ binding }) => binding === "AUTH",
      )?.entrypoint,
      vars: production.vars,
    });
  });

  it.each([
    ["custom domain が無い", []],
    [
      "custom domain が 2 つある",
      [
        { pattern: "a.example.com", custom_domain: true },
        { pattern: "b.example.com", custom_domain: true },
      ],
    ],
  ])("routes に %s と、本番の表を作れない", (_, routes) => {
    expect(() => productionStageOf({ ...production, routes })).toThrow();
  });

  it("custom domain が 1 つなら、それを本番の custom domain にする", () => {
    expect(
      productionStageOf({
        ...production,
        routes: [{ pattern: "a.example.com", custom_domain: true }],
      }).servedAt,
    ).toEqual({
      _tag: "customDomain",
      domain: "a.example.com",
      entry: production.main,
    });
  });
});

describe("wrangler.jsonc は定義が扱う設定だけを持つ", () => {
  it("top-level の key は定義か local の開発が読むものだけ (足した binding や設定は定義が宣言しないまま本番で欠ける)", () => {
    expect(Object.keys(readWranglerJson() as object).sort()).toEqual(
      [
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
      ].sort(),
    );
  });

  it("Flagship の binding は名前だけを持つ (app は alchemy が作るので、app_id も、手元の Worker を本物の app につなぐ remote も書かない)", () => {
    const { flagship } = readWranglerJson() as { flagship: unknown };
    expect(flagship).toEqual([{ binding: FEATURE_FLAGS_BINDING }]);
  });

  it("DO の migration は新しい SQLite の class だけ (改名と削除は alchemy が読まず、本番の DO を作り直す)", () => {
    const { migrations } = readWranglerJson() as {
      migrations: Record<string, unknown>[];
    };
    for (const migration of migrations) {
      expect(Object.keys(migration).sort()).toEqual([
        "new_sqlite_classes",
        "tag",
      ]);
    }
  });
});

describe("表から導く値", () => {
  it("bundle の入口は、入口の basename の .js (wrangler の dry-run の出力名)", () => {
    expect(bundleMainOf("testing/staging-worker.ts")).toBe(
      "./bundle/staging-worker.js",
    );
    expect(bundleMainOf("src/worker.ts")).toBe("./bundle/worker.js");
  });

  it("workflow が読む staging の値は Worker の名前・workers.dev の URL・auth の URL・入口の key=value の行", () => {
    expect(stageOutputs(STAGES.staging)).toBe(
      [
        "worker_name=taimei-staging",
        "url=https://taimei-staging.taimei-staging.workers.dev",
        "auth_url=https://taimei-auth-staging.taimei-staging.workers.dev",
        "entry=testing/staging-worker.ts",
      ].join("\n"),
    );
  });

  it("本番の URL は custom domain の https", () => {
    expect(stageOutputs(STAGES.production)).toContain(
      `url=https://${production.routes[0]?.pattern}\n`,
    );
  });
});

describe("drift の検出が期待する Worker の設定", () => {
  const bindingTypeByName = (stage: "staging" | "production") =>
    Object.fromEntries(
      expectedWorkerSettings(STAGES[stage]).bindings.map(({ name, type }) => [
        name,
        type,
      ]),
    );

  it.each(["staging", "production"] as const)(
    "%s の auth の service binding は、その stage の auth の Worker の、wrangler.jsonc の entrypoint を指すことまで比べる",
    (stage) => {
      expect(
        expectedWorkerSettings(STAGES[stage]).bindings.find(
          ({ name }) => name === "AUTH",
        ),
      ).toEqual({
        name: "AUTH",
        type: "service",
        service: STAGES[stage].authWorkerName,
        entrypoint: production.services.find(
          ({ binding }) => binding === "AUTH",
        )?.entrypoint,
      });
    },
  );

  it.each(["staging", "production"] as const)(
    "%s の deploy が bind する auth の service binding は、その stage の auth の Worker の、wrangler.jsonc の entrypoint を指す",
    (stage) => {
      expect(serviceBindingsOf(STAGES[stage]).AUTH).toEqual({
        type: "service",
        name: "AUTH",
        service: STAGES[stage].authWorkerName,
        entrypoint: production.services.find(
          ({ binding }) => binding === "AUTH",
        )?.entrypoint,
      });
    },
  );

  it("本番は custom domain だけで出し、workers.dev を無効にする", () => {
    expect(expectedWorkerSettings(STAGES.production).workersDev).toBe(false);
  });

  it("staging は Access の後ろの workers.dev で出す", () => {
    expect(expectedWorkerSettings(STAGES.staging).workersDev).toBe(true);
  });

  it("本番の secret は wrangler secret put の secret_text (100% の full deploy だけで出すので deploy で消えない)", () => {
    expect(bindingTypeByName("production")).toMatchObject({
      SENTRY_DSN: "secret_text",
    });
  });

  it("staging は secret を持たず、Sentry に送らない", () => {
    expect(
      expectedWorkerSettings(STAGES.staging).bindings.filter(({ type }) =>
        type.includes("secret"),
      ),
    ).toEqual([]);
  });

  it("Env の secret は optional でしか書けない (staging は secret を持たないので、必須の secret は staging で undefined になる)", () => {
    const kinds: BindingKindsOf<{
      readonly REQUIRED: string;
      readonly OPTIONAL?: string;
    }> = {
      // @ts-expect-error 必須の値を secret にすると、staging で undefined になる
      REQUIRED: "secret",
      OPTIONAL: "secret",
    };
    expect(kinds.OPTIONAL).toBe("secret");
  });

  it("本物の ENV_BINDINGS も、Env の必須の値を secret にしていない (ENV_BINDINGS の satisfies を弱めても、この型の確かめが落ちる)", () => {
    expectTypeOf<EnvBindingKinds>().toExtend<BindingKindsOf<Env>>();
  });

  it("Durable Object の binding は wrangler.jsonc のものと同じ (Env と ENV_BINDINGS に足した Durable Object を wrangler.jsonc に足し忘れると、deploy が作らない)", () => {
    expect(
      expectedWorkerSettings(STAGES.production)
        .bindings.filter(({ type }) => type === "durable_object_namespace")
        .map(({ name }) => name),
    ).toEqual(production.durable_objects.bindings.map(({ name }) => name));
  });
});

describe("deploy の token の権限", () => {
  const DEPLOY_PERMISSIONS = {
    hyperdrive: /Hyperdrive[^、]*Read/,
    durable_object_namespace: /Workers Scripts[^、]*Edit/,
    version_metadata: /Workers Scripts[^、]*Edit/,
    service: /Workers Scripts[^、]*Edit/,
    plain_text: /Workers Scripts[^、]*Edit/,
    secret: /Workers Scripts[^、]*Edit/,
    flagship: /Flagship[^、]*Edit/,
  } as const satisfies Record<EnvBindingKinds[keyof EnvBindingKinds], RegExp>;

  it.each([
    ["production", /^- 本番のアカウントの token の権限: .*$/m],
    ["staging", /^ {3}- `CLOUDFLARE_API_TOKEN`: .*$/m],
  ])(
    "%s の runbook の権限の行は、Worker が持つ binding の種類の権限を全て挙げる (足りないと deploy の alchemy が止まる)",
    (stage, permissionLine) => {
      const runbook = readFileSync(
        join(import.meta.dirname, `../../docs/runbook/${stage}.md`),
        "utf8",
      );
      const [listed = ""] = permissionLine.exec(runbook) ?? [];
      expect(
        Object.values(DEPLOY_PERMISSIONS).filter(
          (permission) => !permission.test(listed),
        ),
      ).toEqual([]);
    },
  );
});

describe("IaC の CLI の入力は、表に無い値で止まる", () => {
  it.each(["", "Staging", "Production"])(
    "stage %j は表に無いので失敗する",
    (name) => {
      expect(() => parseStage(name)).toThrow();
    },
  );

  it.each(["staging", "production"])("stage %s は通る", (name) => {
    expect(parseStage(name)).toBe(name);
  });

  it.each([undefined, ""])(
    "アカウントの ID %j は失敗する (Cloudflare の API の宛先と Access の開発者の policy をどのアカウントにも絞れない)",
    (value) => {
      expect(() => parseAccountId(value)).toThrow();
    },
  );

  it("アカウントの ID は渡した値のまま通る", () => {
    expect(parseAccountId("0123456789abcdef0123456789abcdef")).toBe(
      "0123456789abcdef0123456789abcdef",
    );
  });
});

it("state の置き場の Worker 名は、alchemy beta.84 が name の taimei から作った名前のままにする (変えると既存の state を見失い、全資源を作り直そうとする)", () => {
  expect(STATE_STORE_WORKER_NAME).toBe("alchemy-state-store-taimei");
});

describe("stage の表は、入口と配信のされ方を一緒に動く形でだけ書ける", () => {
  it("custom domain で出す stage に、本番以外の入口は書けない", () => {
    const withStagingEntry: StageConfig = {
      ...STAGES.production,
      // @ts-expect-error 入口は配信のされ方の形が持ち、custom domain の入口は wrangler.jsonc の main だけ
      entry: "testing/staging-worker.ts",
    };
    expect(withStagingEntry.servedAt._tag).toBe("customDomain");
  });

  it("custom domain の入口は、wrangler.jsonc の main から作ったものしか書けない", () => {
    const servedAt: StageConfig["servedAt"] = {
      _tag: "customDomain",
      domain: "a.example.com",
      // @ts-expect-error 本番の入口は productionStageOf が wrangler.jsonc の main から作る
      entry: "testing/staging-worker.ts",
    };
    expect(servedAt._tag).toBe("customDomain");
  });

  it("Access の後ろで出す stage は、入口を持たない (本番以外の入口に決まる)", () => {
    const servedAt: StageConfig["servedAt"] = {
      _tag: "workersDevBehindAccess",
      // @ts-expect-error Access の後ろの入口は本番以外の入口に決まる
      entry: "src/worker.ts",
    };
    expect(servedAt._tag).toBe("workersDevBehindAccess");
  });
});
