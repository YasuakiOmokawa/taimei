import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  APP_DATABASE,
  AUTH_DATABASE,
  postgres,
  WORKER_STATE,
} from "./development-state";
import { requireUnused } from "./ports";
import {
  allUnlessOneFails,
  buildWeb,
  DEVELOPMENT_ENVIRONMENT,
  startApp,
  startAuth,
} from "./start";
import { runUntilStopped } from "./until-stopped";
import { rebuildWebOnChange } from "./watched-web";

const { AUTH_CONSUMER_ORIGIN: appUrl, AUTH_SERVICE_URL: authUrl } =
  DEVELOPMENT_ENVIRONMENT;
const usesTaimeiAuthDevelopment = process.argv.includes(
  "--taimei-auth-development",
);

const requireTaimeiAuthDevelopment = async () => {
  const isHealthy = await fetch(
    `http://127.0.0.1:${new URL(authUrl).port}/health`,
    { signal: AbortSignal.timeout(5_000) },
  ).then(
    ({ ok }) => ok,
    () => false,
  );
  if (!isHealthy) {
    throw new Error(
      `taimei-auth の開発環境が ${authUrl} で答えない。先に起動する`,
    );
  }
};

const startDevelopment = async (interrupted: AbortSignal) => {
  await using started = new AsyncDisposableStack();
  await requireUnused(appUrl);
  await (usesTaimeiAuthDevelopment
    ? requireTaimeiAuthDevelopment()
    : requireUnused(authUrl));
  await postgres.createIfMissing(APP_DATABASE);
  await postgres.createIfMissing(AUTH_DATABASE);
  mkdirSync(WORKER_STATE, { recursive: true });
  const web = mkdtempSync(path.join(tmpdir(), "taimei-served-"));
  started.defer(() => rmSync(web, { recursive: true, force: true }));

  const urls = { appUrl, authUrl };
  const startTaimeiAuth = (giveUp: AbortSignal) =>
    startAuth(
      started,
      { ...urls, databaseUrl: postgres.asOwner(AUTH_DATABASE) },
      giveUp,
    );
  const startTaimei = async (giveUp: AbortSignal) => {
    await Promise.all([postgres.migrateApp(APP_DATABASE), buildWeb(web)]);
    return startApp(
      started,
      {
        ...urls,
        databaseUrl: postgres.asApp(APP_DATABASE),
        web,
        workerState: WORKER_STATE,
      },
      giveUp,
    );
  };
  const exits = await allUnlessOneFails(interrupted, [
    startTaimei,
    ...(usesTaimeiAuthDevelopment ? [] : [startTaimeiAuth]),
  ]);
  await rebuildWebOnChange(started, web);

  const running = started.move();
  return {
    exited: () => Promise.race(exits.map((exit) => exit())),
    stop: () => running.disposeAsync(),
  };
};

await runUntilStopped(startDevelopment, () => ({
  guide: `ログイン: ${appUrl}/dev-home を開き、開発用アカウントを押してから「アプリケーションに戻る」を押す
フィーチャーフラグ: http://localhost:${new URL(appUrl).port}/cdn-cgi/local/explorer/flagship/FLAGS
src/ と web/src/ を直すと反映する。migration・web/public/・package を変えた時は起動し直す
DB とフィーチャーフラグは止めた後も残る。空にするのは bun run dev:reset`,
  leftByKill9: "server",
}));
