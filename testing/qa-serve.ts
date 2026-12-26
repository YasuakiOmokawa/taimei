import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServers } from "./servers";
import { publishServing } from "./serving";
import { runUntilStopped } from "./until-stopped";

const logDirectory = mkdtempSync(path.join(tmpdir(), "taimei-qa-"));

await runUntilStopped(
  (interrupted) => startServers({ logDirectory, interrupted }),
  ({ runId, files, env }) => ({
    guide: `ログイン: ${env.APP_BASE_URL}/dev-home を開き、開発用アカウントを押してから「アプリケーションに戻る」を押す (role は開発者ホームに出る)。cookie は開発環境やほかの qa:serve と共通なので、同時に使う時は browser の profile を分ける
フィーチャーフラグ: http://localhost:${new URL(env.APP_BASE_URL).port}/cdn-cgi/local/explorer/flagship/FLAGS で作って on にし、画面を読み直す
定期処理: bun run qa:cron
log: ${logDirectory}
止めると、DB とフィーチャーフラグも消える`,
    leftByKill9: "server と DB",
    end: publishServing({
      runId,
      files,
      appUrl: env.APP_BASE_URL,
      authUrl: env.AUTH_BASE_URL,
      appLog: path.join(logDirectory, "taimei.log"),
    }),
  }),
).catch((error) => {
  console.error(`server の log: ${logDirectory}`);
  throw error;
});
rmSync(logDirectory, { recursive: true, force: true });
