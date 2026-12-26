import { spawn } from "node:child_process";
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

const responds = (url: string) =>
  fetch(url, { redirect: "manual" }).then(
    ({ ok }) => ok,
    () => false,
  );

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
  while (!(await responds(ready))) {
    if (child.exitCode !== null) {
      throw new Error(`${name} が起動しない\n${Buffer.concat(log)}`);
    }
    await setTimeout(50);
  }
  return () => {
    if (child.pid !== undefined && child.exitCode === null) {
      process.kill(-child.pid, "SIGKILL");
    }
  };
};

export const startServers = async () => {
  const stops = await Promise.all(SERVERS.map(start));
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
};
