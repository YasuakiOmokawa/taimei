import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { expect, it } from "vitest";

const NON_PRODUCTION = "@taimei-code/auth-client-non-production";
const envFile = `node_modules/${NON_PRODUCTION}/development-environment.env`;
const development = parseEnv(readFileSync(envFile, "utf8"));
const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));

type Service = {
  command?: string[];
  environment?: Record<string, string>;
  networks?: Record<string, { aliases?: string[] } | null>;
  ports?: object[];
  volumes?: object[];
};
type Networks = Record<string, { external?: boolean }>;
type Compose = { services: Record<string, Service>; networks?: Networks };

const resolved = (files: readonly string[], ...flags: string[]): Compose => {
  const fileFlags = files.flatMap((file) => ["-f", file]);
  const args = ["compose", ...fileFlags, "config", "--format", "json"];
  return JSON.parse(
    execFileSync("docker", [...args, ...flags], {
      encoding: "utf8",
      stdio: "pipe",
    }),
  );
};

const usual = resolved(["docker-compose.yml"]);
const e2e = resolved(["docker-compose.e2e.yml"]);
const developmentFiles = scripts["up:auth-dev"].match(/(?<=-f )\S+/g);
const connected = resolved(developmentFiles);

it("試験用の taimei-auth は host の loopback だけに開く (試験用の server は OWNER の session を作れるので LAN に開かない)", () => {
  expect(usual.services["taimei-auth"]?.ports).toMatchObject([
    { host_ip: "127.0.0.1", published: "3100", target: 3100 },
  ]);
  expect(e2e.services["taimei-auth"]?.ports ?? []).toEqual([]);
  expect(
    readFileSync("scripts/qa-serve.sh", "utf8").match(/[\w.]*:?\d*:3100\b/g),
  ).toEqual(["127.0.0.1:3110:3100"]);
});

it("手元の DB は host の loopback だけに開く (superuser を既知のパスワードで開くので LAN に開かない)", () => {
  expect(
    ["postgres", "test_db"].map((name) => usual.services[name]?.ports),
  ).toMatchObject([
    [{ host_ip: "127.0.0.1", published: "5433" }],
    [{ host_ip: "127.0.0.1", published: "5436" }],
  ]);
  expect(readFileSync("scripts/qa-serve.sh", "utf8")).toContain(
    " -p 127.0.0.1:5446:5432 ",
  );
});

it("e2e のブラウザは taimei の host だけを引け、e2e の container は root の本番以外の package を read-only で mount する", () => {
  expect(
    readFileSync("e2e/playwright.config.ts", "utf8").match(
      /--host-resolver-rules=[^"]*/g,
    ),
  ).toEqual([
    "--host-resolver-rules=MAP app.taimei-code.localhost e2e-application, MAP * ~NOTFOUND",
  ]);
  expect(e2e.services.e2e?.volumes).toContainEqual(
    expect.objectContaining({
      source: expect.stringContaining(`/node_modules/${NON_PRODUCTION}`),
      target: `/app/node_modules/${NON_PRODUCTION}`,
      read_only: true,
    }),
  );
});

it("taimei-auth の開発環境につなぐ起動は、試験用の auth と DB を起こさず、開発環境の file と同じ host・port で同じ machine の auth へ中継する (違うと cookie が届かないか origin を拒まれる)", () => {
  expect(Object.keys(connected.services)).not.toContain("taimei-auth-postgres");
  const { application, "taimei-auth": relay } = connected.services;
  expect(relay?.ports ?? []).toEqual([]);
  const external = (name: string) => connected.networks?.[name]?.external;
  expect(Object.keys(relay?.networks ?? {}).some(external)).toBe(true);
  const consumer = new URL(String(development.AUTH_CONSUMER_ORIGIN));
  const auth = new URL(String(development.AUTH_SERVICE_URL));
  expect(application).toMatchObject({
    ports: [{ published: consumer.port, target: Number(consumer.port) }],
    environment: { PORT: consumer.port, LOCAL_UPSTREAM: consumer.host },
    networks: {
      default: { aliases: expect.arrayContaining([consumer.hostname]) },
    },
  });
  expect(relay).toMatchObject({
    environment: { PORT: auth.port },
    networks: { default: { aliases: expect.arrayContaining([auth.hostname]) } },
  });
});

it("taimei-auth の開発環境につなぐ起動の app は、いつもの環境に本番以外の package の開発環境の file の値を重ね、同じ名前の変数を environment に書き直さない (environment は env_file に勝ち、開発環境が値を変えても気づけない)", () => {
  expect(connected.services.application?.environment).toEqual({
    ...usual.services.application?.environment,
    ...development,
    AUTH_URL: development.AUTH_SERVICE_URL,
  });
  const written = JSON.stringify(
    resolved(developmentFiles, "--no-interpolate").services.application
      ?.environment,
  );
  expect(
    Object.keys(development).filter((name) => written.includes(`"${name}`)),
  ).toEqual([]);
});

it("repo の file は、taimei-auth の service key と試験の環境の secret を書かない (secret は compose の断片の既定値が持つ)", () => {
  const excluded = [
    ":!docs",
    ":!.claude",
    ":!src/__tests__/compose.test.ts",
    ":(exclude,glob)**/.env*",
  ];
  const terms = "SERVICE_KEY|service-key|serviceKey|TAIMEI_AUTH_SECRET";
  const args = ["grep", "--untracked", "-IinE", terms, "--", ".", ...excluded];
  const { status, stdout } = spawnSync("git", args, { encoding: "utf8" });
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
});

it.each([
  ["", { status: 1, stdout: "" }],
  ["echo 流した", { status: 0, stdout: "流した\n" }],
])(
  "e2e の container は、渡した command (%j) を流し、渡さなければ何も流さずに失敗する",
  (command, outcome) => {
    const [shell = "", ...args] = (e2e.services.e2e?.command ?? []).map((arg) =>
      arg.replaceAll("$$", "$"),
    );
    expect(Object.keys(e2e.services.e2e?.environment ?? {})).toContain(
      "E2E_SERVICE_COMMAND",
    );
    expect(
      spawnSync(shell, args, {
        encoding: "utf8",
        env: { PATH: process.env.PATH, E2E_SERVICE_COMMAND: command },
      }),
    ).toMatchObject(outcome);
  },
);
