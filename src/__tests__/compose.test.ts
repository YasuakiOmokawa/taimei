import { execFileSync, spawnSync } from "node:child_process";
import { expect, it, vi } from "vitest";

type Compose = { services: Record<string, unknown> };

const compose: Compose = JSON.parse(
  execFileSync("docker", ["compose", "config", "--format", "json"], {
    encoding: "utf8",
    stdio: "pipe",
  }),
);

it("Docker に置くのは PostgreSQL の container だけで、どれも host の loopback だけに開く (superuser を既知のパスワードで開くので LAN に開かない)", () => {
  expect(compose.services).toEqual({
    postgres: expect.objectContaining({
      image: expect.stringMatching(/^postgres:18\./),
      ports: [
        expect.objectContaining({ host_ip: "127.0.0.1", published: "5433" }),
      ],
    }),
    test_db: expect.objectContaining({
      image: expect.stringMatching(/^postgres:18\./),
      ports: [
        expect.objectContaining({ host_ip: "127.0.0.1", published: "5436" }),
      ],
    }),
  });
});

it("taimei の image を build する file を repo に置かない", () => {
  const { status, stdout } = spawnSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  );
  expect(status).toBe(0);
  expect(
    stdout.split("\n").filter((file) => /dockerfile|dockerignore/i.test(file)),
  ).toEqual([]);
  expect(JSON.stringify(compose.services)).not.toContain('"build"');
});

it("e2e のブラウザは taimei の host だけを引ける", async () => {
  vi.stubEnv("APP_BASE_URL", "http://app.taimei-code.localhost:4001");
  vi.stubEnv("E2E_RESULTS", "test-results/unit");
  const { default: config } = await import("@/e2e/playwright.config");
  vi.unstubAllEnvs();
  expect(config.projects?.map(({ use }) => use?.launchOptions?.args)).toEqual([
    [
      "--host-resolver-rules=MAP app.taimei-code.localhost 127.0.0.1, MAP * ~NOTFOUND",
    ],
  ]);
});

it("repo の file は、taimei-auth の service key と試験の環境の secret を書かない (secret は本番以外の package の既定値が持つ)", () => {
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
