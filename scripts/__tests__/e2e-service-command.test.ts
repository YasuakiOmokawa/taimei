import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const E2E_COMPOSE = "docker-compose.e2e.yml";

type ResolvedService = Readonly<{
  command: readonly string[];
  environment?: Readonly<Record<string, string | null>>;
}>;

const runE2eServiceCommand = (serviceCommand: string | undefined) => {
  const { E2E_SERVICE_COMMAND: _, ...withoutCommand } = process.env;
  const env =
    serviceCommand === undefined
      ? withoutCommand
      : { ...withoutCommand, E2E_SERVICE_COMMAND: serviceCommand };
  const resolved = spawnSync(
    "docker",
    ["compose", "-f", E2E_COMPOSE, "config", "--format", "json"],
    { cwd: REPO_ROOT, encoding: "utf8", env },
  );
  if (resolved.status !== 0) {
    throw new Error(
      `docker-compose.e2e.yml の設定を解けない: ${resolved.stderr}`,
    );
  }
  const service: ResolvedService = JSON.parse(resolved.stdout).services.e2e;
  const [shell, ...args] = service.command.map((arg) =>
    arg.replaceAll("$$", "$"),
  );
  if (shell === undefined) {
    throw new Error("e2e の service に command が無い");
  }
  const result = spawnSync(shell, args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      ...Object.fromEntries(
        Object.entries(service.environment ?? {}).map(([name, value]) => [
          name,
          value ?? "",
        ]),
      ),
    },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

describe("e2e の compose の command", () => {
  it("E2E_SERVICE_COMMAND を渡さずに解いた docker-compose.e2e.yml の e2e の service の command は、流すと 0 以外で終わる", () => {
    expect(runE2eServiceCommand(undefined).status).not.toBe(0);
  });

  it("E2E_SERVICE_COMMAND を渡して解いた docker-compose.e2e.yml の e2e の service の command は、流すとその値を流す", () => {
    expect(runE2eServiceCommand("echo e2e の command を流した")).toEqual({
      status: 0,
      output: "e2e の command を流した\n",
    });
  });
});
