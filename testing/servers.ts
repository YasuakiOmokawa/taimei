import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { postgresServerAt } from "./postgres-server";
import { allUnlessOneFails, buildWeb, startApp, startAuth } from "./start";

const postgres = postgresServerAt("127.0.0.1:5436");

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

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
  for (const database of [appDatabase, authDatabase]) {
    await postgres.create(database);
    started.defer(async () => {
      await postgres.dropIfExists(database);
    });
  }

  const appUrl = `http://app.taimei-code.localhost:${await freePort()}`;
  const authUrl = `http://auth.taimei-code.localhost:${await freePort()}`;
  const urls = { appUrl, authUrl, logDirectory };
  const web = path.join(files, "web");
  const exits = await allUnlessOneFails(interrupted, [
    (giveUp) =>
      startAuth(
        started,
        { ...urls, databaseUrl: postgres.asOwner(authDatabase) },
        giveUp,
      ),
    async (giveUp) => {
      await Promise.all([postgres.migrateApp(appDatabase), buildWeb(web)]);
      return startApp(
        started,
        {
          ...urls,
          databaseUrl: postgres.asApp(appDatabase),
          web,
          workerState: path.join(files, "worker"),
        },
        giveUp,
      );
    },
  ]);

  const running = started.move();
  return {
    runId,
    files,
    env: {
      APP_BASE_URL: appUrl,
      AUTH_BASE_URL: authUrl,
      APP_DATABASE_URL: postgres.asOwner(appDatabase),
    },
    exited: () => Promise.race(exits.map((exit) => exit())),
    stop: () => running.disposeAsync(),
  };
};
