import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { expect, it, onTestFinished, vi } from "vitest";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import type { Serving } from "../serving";

const start = () => {
  const temporary = mkdtempSync(path.join(tmpdir(), "qa-serve-test-"));
  const servingFile = path.join(temporary, "serving.json");
  const env = {
    ...process.env,
    TMPDIR: temporary,
    QA_SERVING_FILE: servingFile,
  };
  const child = spawn("bun", ["testing/qa-serve.ts"], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
    detached: true,
  });
  onTestFinished(() => {
    child.kill();
  });
  const leftFiles = () =>
    readdirSync(temporary).filter((name) => /^taimei-|^serving/.test(name));
  let printed = "";
  child.stdout.on("data", (chunk: Buffer) => {
    printed += chunk;
  });
  return {
    env,
    untilServing: async (): Promise<Serving> => {
      await vi.waitFor(() => expect(printed).toContain("止める: "), 40_000);
      return JSON.parse(readFileSync(servingFile, "utf8"));
    },
    untilStarting: () =>
      vi.waitFor(() => expect(leftFiles()).toHaveLength(2), 10_000),
    pressCtrlC: async () => {
      const exited = once(child, "exit");
      process.kill(-(child.pid ?? 0), "SIGINT");
      return (await exited)[0];
    },
    terminate: async () => {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      return (await exited)[0];
    },
    leftFiles,
  };
};

const databasesOf = async (runId: string) => {
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  const { rowCount } = await client.query(
    "SELECT FROM pg_database WHERE datname LIKE '%' || $1",
    [runId],
  );
  await client.end();
  return rowCount;
};

const answers = (url: string) =>
  fetch(`http://127.0.0.1:${new URL(url).port}/`, { redirect: "manual" }).then(
    () => true,
    () => false,
  );

it("qa:serve は、定期処理を qa:cron で流せて、SIGTERM の後に server・DB・置き場を残さない", async () => {
  const running = start();
  const { appUrl, authUrl, runId, files } = await running.untilServing();
  const left = async () => ({
    servers: [await answers(appUrl), await answers(authUrl)],
    databases: await databasesOf(runId),
    files: existsSync(files),
  });
  expect(await left()).toEqual({
    servers: [true, true],
    databases: 2,
    files: true,
  });

  const { stdout, stderr } = spawnSync("bun", ["testing/qa-cron.ts"], {
    encoding: "utf8",
    env: running.env,
    timeout: 20_000,
  });
  expect({ stdout, stderr }).toEqual({
    stdout: expect.stringMatching(/^purge-departed \{ deletedCompanyIds: \[\]/),
    stderr: "",
  });

  expect(await running.terminate()).toBe(0);
  expect(await left()).toEqual({
    servers: [false, false],
    databases: 0,
    files: false,
  });
  expect(running.leftFiles()).toEqual([]);
}, 60_000);

it("起動の途中で Ctrl-C を押しても、置き場を残さずに終わる", async () => {
  const running = start();
  await running.untilStarting();

  expect(await running.pressCtrlC()).toBe(0);

  expect(running.leftFiles()).toEqual([]);
}, 30_000);
