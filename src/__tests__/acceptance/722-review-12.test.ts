import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TeamId } from "@/db/ids";
import { expectedWorkerSettings, STAGES, stageOutputs } from "@/infra/stages";
import { readWranglerConfig } from "@/infra/wrangler-config";
import { sqliteStorage } from "@/src/services/__tests__/sqlite-storage";
import {
  LIFETIME_MS,
  type TeamListSnapshot,
  TeamListStore,
} from "@/src/services/team-list-store";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

const snapshotOf = (version: number, name: string): TeamListSnapshot => ({
  version,
  teams: [
    {
      id: TeamId.make("11111111-1111-4111-8111-111111111111"),
      name,
      assignedUserIds: ["u_1"],
    },
  ],
});

const PLACED_VERSION = 5;
const PLACED_WORKER = "w1";
const PLACED = snapshotOf(PLACED_VERSION, "置いてある一覧");

afterEach(() => {
  vi.useRealTimers();
});

const storeIn = (placed: "空" | "寿命内" | "寿命切れ") => {
  vi.useFakeTimers({ now: 1_000_000_000_000, toFake: ["Date"] });
  const store = new TeamListStore(sqliteStorage());
  if (placed !== "空") {
    store.replace(PLACED_WORKER, PLACED);
  }
  vi.advanceTimersByTime(placed === "寿命切れ" ? LIFETIME_MS : 1);
  return store;
};

describe("#722 12-2 DO の一覧の写しの、置いてある状態と届いた版", () => {
  it.each([
    ["空", "小さい版", "書く", 4, PLACED_WORKER],
    ["空", "同じ版・同じ Worker", "書く", 5, PLACED_WORKER],
    ["空", "同じ版・別の Worker", "書く", 5, "w2"],
    ["空", "大きい版", "書く", 6, PLACED_WORKER],
    ["寿命内", "小さい版", "何もしない", 4, PLACED_WORKER],
    ["寿命内", "同じ版・同じ Worker", "何もしない", 5, PLACED_WORKER],
    ["寿命内", "同じ版・別の Worker", "書く", 5, "w2"],
    ["寿命内", "大きい版", "書く", 6, PLACED_WORKER],
    ["寿命切れ", "小さい版", "書く", 4, PLACED_WORKER],
    ["寿命切れ", "同じ版・同じ Worker", "寿命だけ延ばす", 5, PLACED_WORKER],
    ["寿命切れ", "同じ版・別の Worker", "書く", 5, "w2"],
    ["寿命切れ", "大きい版", "書く", 6, PLACED_WORKER],
  ] as const)(
    "版 5 を置いた状態が%sの時に%sを置くと、%s",
    (placed, _incoming, handling, version, workerVersion) => {
      const store = storeIn(placed);
      const incoming = snapshotOf(version, "届いた一覧");

      store.replace(workerVersion, incoming);

      const readByIncomingWorker = store.read(workerVersion);
      const readByPlacedWorker = store.read(PLACED_WORKER);
      if (handling === "書く") {
        expect(readByIncomingWorker).toEqual(incoming);
      } else {
        expect(readByPlacedWorker).toEqual(PLACED);
      }
    },
  );
});

describe("#722 12-3 workflow と drift の検出が読む stage の値", () => {
  const production = readWranglerConfig();
  const productionDomain = production.routes.find(
    ({ custom_domain }) => custom_domain,
  )?.pattern;
  const productionAuthUrl = production.vars.AUTH_URL;
  const productionAuth = production.services.find(
    ({ binding }) => binding === "AUTH",
  );
  const bindingsButSecretsOf = (authService: string | undefined) => [
    { name: "ASSETS", type: "assets" },
    { name: "HYPERDRIVE", type: "hyperdrive" },
    { name: "COMPANY_TEAM_LIST", type: "durable_object_namespace" },
    { name: "CF_VERSION_METADATA", type: "version_metadata" },
    { name: "FLAGS", type: "flagship" },
    { name: "AUTH_URL", type: "plain_text" },
    {
      name: "AUTH",
      type: "service",
      service: authService,
      entrypoint: "ConsumerEntrypoint",
    },
  ];

  it("staging の Worker の名前・URL・auth の URL・入口の行と、drift の検出が期待する binding と workers.dev は今と同じ", () => {
    expect({
      outputs: stageOutputs(STAGES.staging),
      settings: expectedWorkerSettings(STAGES.staging),
    }).toEqual({
      outputs: [
        "worker_name=taimei-staging",
        "url=https://taimei-staging.taimei-staging.workers.dev",
        "auth_url=https://taimei-auth-staging.taimei-staging.workers.dev",
        "entry=testing/staging-worker.ts",
      ].join("\n"),
      settings: {
        bindings: bindingsButSecretsOf("taimei-auth-staging"),
        workersDev: true,
        observability: true,
      },
    });
  });

  it("本番の Worker の名前・URL・auth の URL・入口の行と、drift の検出が期待する binding と workers.dev は今と同じ", () => {
    expect({
      outputs: stageOutputs(STAGES.production),
      settings: expectedWorkerSettings(STAGES.production),
    }).toEqual({
      outputs: [
        `worker_name=${production.name}`,
        `url=https://${productionDomain}`,
        `auth_url=${productionAuthUrl}`,
        `entry=${production.main}`,
      ].join("\n"),
      settings: {
        bindings: [
          ...bindingsButSecretsOf(productionAuth?.service),
          { name: "SENTRY_DSN", type: "secret_text" },
        ],
        workersDev: false,
        observability: true,
      },
    });
  });
});

describe("#722 12-10 DB のテストの接続先", () => {
  it("shell の DATABASE_URL に別の DB を入れて DB のテストの設定を読むと、接続先は test_db (localhost:5436/taimei_test) のまま", () => {
    const result = spawnSync(
      "bun",
      [
        "-e",
        'const { TEST_DATABASE_URL } = await import("./src/services/__tests__/db/global-setup.ts"); console.log(new URL(TEST_DATABASE_URL).host + new URL(TEST_DATABASE_URL).pathname);',
      ],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL:
            "postgresql://postgres:password@staging.invalid:5432/neondb",
        },
      },
    );

    expect(result.stdout.trim()).toBe("localhost:5436/taimei_test");
  });
});

describe("#722 12-6 GLOSSARY の未記入", () => {
  it("GLOSSARY.md が「未記入」の項を持ち、その項が「未経験」に触れる", () => {
    const glossary = readFileSync(path.join(REPO_ROOT, "GLOSSARY.md"), "utf8");
    const entry = glossary
      .split("\n\n")
      .find((block) => block.startsWith("**未記入**"));

    expect(entry).toBeDefined();
    expect(entry).toContain("未経験");
  });
});
