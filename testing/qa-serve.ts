import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { interruptedBySignal, untilAborted } from "./interruption";
import { startServers } from "./servers";
import { publishServing } from "./serving";

const interrupted = interruptedBySignal();
const logDirectory = mkdtempSync(path.join(tmpdir(), "taimei-qa-"));

const serve = async () => {
  const { runId, files, env, exited, stop } = await startServers({
    logDirectory,
    interrupted,
  });
  try {
    const unpublish = publishServing({
      runId,
      files,
      appUrl: env.APP_BASE_URL,
      authUrl: env.AUTH_BASE_URL,
      appLog: path.join(logDirectory, "taimei.log"),
    });
    try {
      console.log(`
ログイン: ${env.APP_BASE_URL}/dev-home を開き、開発用アカウントを押してから「アプリケーションに戻る」を押す (role は開発者ホームに出る)。cookie は開発環境やほかの qa:serve と共通なので、同時に使う時は browser の profile を分ける
フィーチャーフラグ: http://localhost:${new URL(env.APP_BASE_URL).port}/cdn-cgi/local/explorer/flagship/FLAGS で作って on にし、画面を読み直す
定期処理: bun run qa:cron
log: ${logDirectory}
止める: Ctrl-C。background なら kill ${process.pid} (kill -9 は server と DB を残す)。DB とフィーチャーフラグも消える`);
      const failure = await Promise.race([untilAborted(interrupted), exited()]);
      if (failure !== undefined) {
        throw new Error(failure);
      }
    } finally {
      unpublish();
    }
  } finally {
    await stop();
  }
};

try {
  await serve();
} catch (error) {
  if (!interrupted.aborted) {
    console.error(`server の log: ${logDirectory}`);
    throw error;
  }
}
rmSync(logDirectory, { recursive: true, force: true });
