import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { Client } from "pg";

const SERVER = "127.0.0.1:5436";
const OWNER = `postgres://postgres:password@${SERVER}`;
const APP_ROLE = `postgres://taimei_app:taimei_app@${SERVER}`;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const responds = (url: string) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2_000) }).then(
    ({ ok }) => ok,
    () => false,
  );

const untilReady = async (child: ChildProcess, url: string) => {
  const deadline = Date.now() + 30_000;
  while (child.exitCode === null && Date.now() < deadline) {
    if (await responds(url)) {
      return true;
    }
    await setTimeout(50);
  }
  return false;
};

const killGroupOf = ({ pid, exitCode }: ChildProcess) => {
  if (pid !== undefined && exitCode === null) {
    process.kill(-pid, "SIGKILL");
  }
};

const start = async (
  name: string,
  command: string,
  ready: string,
  env: Record<string, string>,
) => {
  const log: Buffer[] = [];
  const child = spawn("bash", ["-c", command], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => log.push(chunk));
  }
  if (await untilReady(child, ready)) {
    return () => killGroupOf(child);
  }
  killGroupOf(child);
  throw new Error(`${name} が起動しない\n${Buffer.concat(log)}`);
};

const asOwner = async (...statements: string[]) => {
  const client = new Client({ connectionString: `${OWNER}/postgres` });
  await client.connect();
  for (const statement of statements) {
    await client.query(statement);
  }
  await client.end();
};

export const startServers = async () => {
  const run = randomUUID().slice(0, 8);
  const [appPort, authPort] = await Promise.all([freePort(), freePort()]);
  const [appDb, authDb] = [`e2e_app_${run}`, `e2e_auth_${run}`];
  const state = mkdtempSync(path.join(tmpdir(), "taimei-e2e-"));
  await asOwner(`CREATE DATABASE ${appDb}`, `CREATE DATABASE ${authDb}`);
  const appUrl = `http://app.taimei-code.localhost:${appPort}`;
  const authUrl = `http://auth.taimei-code.localhost:${authPort}`;
  const kills = await Promise.all([
    start(
      "auth",
      "bun poc/auth-server.mjs",
      `http://127.0.0.1:${authPort}/health`,
      {
        DATABASE_URL: `${OWNER}/${authDb}`,
        TAIMEI_AUTH_PORT: String(authPort),
        TAIMEI_AUTH_URL: authUrl,
        TAIMEI_AUTH_CONSUMER_ORIGINS: appUrl,
      },
    ),
    start(
      "app",
      `bun poc/migrate.mjs ${OWNER}/${appDb} && exec node node_modules/wrangler/bin/wrangler.js dev testing/local-worker.ts --ip 127.0.0.1 --port ${appPort} --inspector-port 0 --local-upstream ${new URL(appUrl).host} --persist-to ${state} --env-file /dev/null --var AUTH_URL:${authUrl} --var AUTH_SERVICE_URL:${authUrl}`,
      `http://127.0.0.1:${appPort}/`,
      {
        CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: `${APP_ROLE}/${appDb}`,
        WRANGLER_SEND_METRICS: "false",
      },
    ),
  ]);
  return {
    env: {
      APP_BASE_URL: appUrl,
      AUTH_BASE_URL: authUrl,
      APP_DATABASE_URL: `${OWNER}/${appDb}`,
    },
    stop: async () => {
      for (const kill of kills) {
        kill();
      }
      await asOwner(
        `DROP DATABASE ${appDb} WITH (FORCE)`,
        `DROP DATABASE ${authDb} WITH (FORCE)`,
      );
      rmSync(state, { recursive: true, force: true });
    },
  };
};
