import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv, promisify } from "node:util";
import type { AppRoleUrl, PostgresServer } from "./postgres-server";
import { startProcess } from "./processes";

const run = promisify(execFile);

export const DEVELOPMENT_ENVIRONMENT = parseEnv(
  readFileSync(
    "node_modules/@taimei-code/auth-client-non-production/development-environment.env",
    "utf8",
  ),
) as Readonly<
  Record<
    "AUTH_SERVICE_URL" | "AUTH_COOKIE_DOMAIN" | "AUTH_CONSUMER_ORIGIN",
    string
  >
>;

export const prerender = (directory: string) =>
  run("bun", ["web/prerender.ts", directory]);

const buildWeb = async (directory: string) => {
  await run("node_modules/.bin/vite", [
    "build",
    "--config=web/vite.config.ts",
    `--outDir=${directory}`,
    "--emptyOutDir",
  ]);
  await prerender(directory);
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

type Urls = {
  readonly appUrl: string;
  readonly authUrl: string;
  readonly logDirectory?: string;
};

const logFileIn = (directory: string | undefined, name: string) =>
  directory === undefined ? {} : { logFile: path.join(directory, name) };

const startAuth = (
  started: AsyncDisposableStack,
  {
    appUrl,
    authUrl,
    databaseUrl,
    logDirectory,
  }: Urls & { readonly databaseUrl: string },
  giveUp: AbortSignal,
) => {
  const { port } = new URL(authUrl);
  return startProcess(
    started,
    {
      name: "taimei-auth",
      command: ["node_modules/.bin/taimei-auth-testing"],
      env: {
        DATABASE_URL: databaseUrl,
        TAIMEI_AUTH_PORT: port,
        TAIMEI_AUTH_URL: authUrl,
        TAIMEI_AUTH_COOKIE_DOMAIN: DEVELOPMENT_ENVIRONMENT.AUTH_COOKIE_DOMAIN,
        TAIMEI_AUTH_CONSUMER_ORIGINS: appUrl,
        TAIMEI_AUTH_APP_NAME: "taimei",
      },
      ...logFileIn(logDirectory, "taimei-auth.log"),
      readyUrl: `http://127.0.0.1:${port}/health`,
    },
    giveUp,
  );
};

const startApp = (
  started: AsyncDisposableStack,
  {
    appUrl,
    authUrl,
    databaseUrl,
    logDirectory,
    web,
    workerState,
  }: Urls & {
    readonly databaseUrl: AppRoleUrl;
    readonly web: string;
    readonly workerState: string;
  },
  giveUp: AbortSignal,
) => {
  const { host, port } = new URL(appUrl);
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
        `--port=${port}`,
        "--inspector-ip=127.0.0.1",
        "--inspector-port=0",
        `--local-upstream=${host}`,
        `--persist-to=${workerState}`,
        "--env-file=/dev/null",
        `--var=AUTH_URL:${authUrl}`,
        `--var=AUTH_SERVICE_URL:${authUrl}`,
      ],
      env: {
        CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
        WRANGLER_SEND_METRICS: "false",
      },
      ...logFileIn(logDirectory, "taimei.log"),
      readyUrl: `http://127.0.0.1:${port}/`,
    },
    giveUp,
  );
};

export const startTaimei = async (
  started: AsyncDisposableStack,
  interrupted: AbortSignal,
  {
    postgres,
    appDatabase,
    authDatabase,
    authIsRunning = false,
    web,
    workerState,
    ...urls
  }: Urls & {
    readonly postgres: PostgresServer;
    readonly appDatabase: string;
    readonly authDatabase: string;
    readonly authIsRunning?: boolean;
    readonly web: string;
    readonly workerState: string;
  },
) => {
  const exits = await allUnlessOneFails(interrupted, [
    async (giveUp: AbortSignal) => {
      await Promise.all([postgres.migrateApp(appDatabase), buildWeb(web)]);
      const databaseUrl = postgres.asApp(appDatabase);
      return startApp(
        started,
        { ...urls, databaseUrl, web, workerState },
        giveUp,
      );
    },
    ...(authIsRunning
      ? []
      : [
          (giveUp: AbortSignal) =>
            startAuth(
              started,
              { ...urls, databaseUrl: postgres.asOwner(authDatabase) },
              giveUp,
            ),
        ]),
  ]);
  return () => Promise.race(exits.map((exit) => exit()));
};
