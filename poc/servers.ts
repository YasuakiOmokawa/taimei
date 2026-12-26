import { type ChildProcess, spawn } from "node:child_process";
import { setTimeout } from "node:timers/promises";

type Server = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly ready: string;
  readonly env: Readonly<Record<string, string>>;
};

const OWNER = "postgres://postgres:password@127.0.0.1:5436";
const APP_ROLE = "postgres://taimei_app:taimei_app@127.0.0.1:5436";

export const APP_URL = "http://app.taimei-code.localhost:3001";
export const AUTH_URL = "http://auth.taimei-code.localhost:3100";
export const APP_OWNER_DATABASE_URL = `${OWNER}/e2e_app`;

const SERVERS: readonly Server[] = [
  {
    name: "auth",
    command: ["bun", "poc/auth-server.mjs"],
    ready: "http://127.0.0.1:3100/health",
    env: { DATABASE_URL: `${OWNER}/e2e_auth` },
  },
  {
    name: "app",
    command: ["bash", "poc/app-server.sh"],
    ready: "http://127.0.0.1:3001/",
    env: {
      MIGRATION_DATABASE_URL: APP_OWNER_DATABASE_URL,
      DATABASE_URL: `${APP_ROLE}/e2e_app`,
      PORT: "3001",
      LOCAL_UPSTREAM: new URL(APP_URL).host,
      AUTH_URL,
      AUTH_SERVICE_URL: AUTH_URL,
    },
  },
];

const READY_WITHIN_MS = 30_000;

const responds = (url: string) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2_000) }).then(
    ({ ok }) => ok,
    () => false,
  );

const untilReady = async (child: ChildProcess, url: string) => {
  const deadline = Date.now() + READY_WITHIN_MS;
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

const start = async ({
  name,
  command: [file, ...args],
  ready,
  env,
}: Server) => {
  const log: Buffer[] = [];
  const child = spawn(file, args, {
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

export const startServers = async () => {
  const servers = await Promise.allSettled(SERVERS.map(start));
  const stopServers = () => {
    for (const server of servers) {
      if (server.status === "fulfilled") {
        server.value();
      }
    }
  };
  for (const server of servers) {
    if (server.status === "rejected") {
      stopServers();
      throw server.reason;
    }
  }
  return stopServers;
};
