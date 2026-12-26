import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv, promisify } from "node:util";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { startProcess } from "./processes";

const POSTGRES = "127.0.0.1:5436";
const AS_OWNER = `postgres://postgres:password@${POSTGRES}`;
const AS_APP = `postgres://taimei_app:taimei_app@${POSTGRES}`;

const run = promisify(execFile);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const asOwnerOf = async <T>(
  database: string,
  use: (client: Client) => Promise<T>,
) => {
  const client = new Client({ connectionString: `${AS_OWNER}/${database}` });
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
};

const createDatabase = async (started: AsyncDisposableStack, name: string) => {
  await asOwnerOf("postgres", (client) =>
    client.query(`CREATE DATABASE ${name}`),
  );
  started.defer(async () => {
    await asOwnerOf("postgres", (client) =>
      client.query(`DROP DATABASE ${name} WITH (FORCE)`),
    );
  });
};

const migrateAppDatabase = (name: string) =>
  asOwnerOf(name, async (client) => {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.query(readFileSync("db/local-app-role.sql", "utf8"));
  });

const buildWeb = async (directory: string) => {
  await run("node_modules/.bin/vite", [
    "build",
    "--config=web/vite.config.ts",
    `--outDir=${directory}`,
    "--emptyOutDir",
  ]);
  await run("bun", ["web/prerender.ts", directory]);
};

const allUnlessOneFails = async <T>(
  interrupted: AbortSignal,
  tasks: readonly ((giveUp: AbortSignal) => Promise<T>)[],
) => {
  const failed = new AbortController();
  const giveUp = AbortSignal.any([interrupted, failed.signal]);
  const results = await Promise.allSettled(
    tasks.map((task) =>
      task(giveUp).catch((error) => {
        failed.abort(error);
        throw error;
      }),
    ),
  );
  failed.signal.throwIfAborted();
  return results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
};

export const startServers = async ({
  logDirectory,
  interrupted = new AbortController().signal,
}: {
  readonly logDirectory: string;
  readonly interrupted?: AbortSignal;
}) => {
  await using started = new AsyncDisposableStack();
  const runId = randomUUID().slice(0, 8);
  const appDatabase = `taimei_run_${runId}`;
  const authDatabase = `taimei_auth_run_${runId}`;
  const files = mkdtempSync(path.join(tmpdir(), "taimei-run-"));
  started.defer(() => rmSync(files, { recursive: true, force: true }));
  mkdirSync(logDirectory, { recursive: true });
  await createDatabase(started, appDatabase);
  await createDatabase(started, authDatabase);

  const appPort = await freePort();
  const authPort = await freePort();
  const appUrl = `http://app.taimei-code.localhost:${appPort}`;
  const authUrl = `http://auth.taimei-code.localhost:${authPort}`;
  const web = path.join(files, "web");

  const startAuth = (giveUp: AbortSignal) =>
    startProcess(
      started,
      {
        name: "taimei-auth",
        command: ["node_modules/.bin/taimei-auth-testing"],
        env: {
          ...(parseEnv(readFileSync("e2e/taimei-auth.env", "utf8")) as Record<
            string,
            string
          >),
          DATABASE_URL: `${AS_OWNER}/${authDatabase}`,
          TAIMEI_AUTH_PORT: String(authPort),
          TAIMEI_AUTH_URL: authUrl,
          TAIMEI_AUTH_CONSUMER_ORIGINS: appUrl,
        },
        logFile: path.join(logDirectory, "taimei-auth.log"),
        readyUrl: `http://127.0.0.1:${authPort}/health`,
      },
      giveUp,
    );

  const startApp = async (giveUp: AbortSignal) => {
    await Promise.all([migrateAppDatabase(appDatabase), buildWeb(web)]);
    return startProcess(
      started,
      {
        name: "taimei",
        command: [
          "node",
          "node_modules/wrangler/bin/wrangler.js",
          "dev",
          "testing/local-worker.ts",
          `--assets=${web}`,
          "--ip=127.0.0.1",
          `--port=${appPort}`,
          "--inspector-ip=127.0.0.1",
          "--inspector-port=0",
          `--local-upstream=${new URL(appUrl).host}`,
          `--persist-to=${path.join(files, "worker")}`,
          "--env-file=/dev/null",
          `--var=AUTH_URL:${authUrl}`,
          `--var=AUTH_SERVICE_URL:${authUrl}`,
        ],
        env: {
          CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: `${AS_APP}/${appDatabase}`,
          WRANGLER_SEND_METRICS: "false",
        },
        logFile: path.join(logDirectory, "taimei.log"),
        readyUrl: `http://127.0.0.1:${appPort}/`,
      },
      giveUp,
    );
  };

  const exits = await allUnlessOneFails(interrupted, [startAuth, startApp]);

  const running = started.move();
  return {
    runId,
    files,
    env: {
      APP_BASE_URL: appUrl,
      AUTH_BASE_URL: authUrl,
      APP_DATABASE_URL: `${AS_OWNER}/${appDatabase}`,
    },
    exited: () => Promise.race(exits.map((exit) => exit())),
    stop: () => running.disposeAsync(),
  };
};
