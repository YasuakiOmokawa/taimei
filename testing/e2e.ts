import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { interruptedBySignal } from "./interruption";
import { startServers } from "./servers";

const PLAYWRIGHT_REPORTS_INTERRUPTION_WITHIN_MS = 3_000;
const ALL_RESULTS = path.resolve("e2e/test-results");
const results = path.join(ALL_RESULTS, `${Date.now()}-${process.pid}`);

const interrupted = interruptedBySignal();

const playwrightExitCode = (env: Readonly<Record<string, string>>) =>
  new Promise<number>((resolve, reject) => {
    const playwright = spawn(
      "node_modules/.bin/playwright",
      ["test", "-c", "e2e", ...process.argv.slice(2)],
      { stdio: "inherit", env: { ...process.env, ...env } },
    );
    interrupted.addEventListener("abort", () => {
      setTimeout(
        () => playwright.kill(),
        PLAYWRIGHT_REPORTS_INTERRUPTION_WITHIN_MS,
      ).unref();
    });
    playwright.once("error", reject);
    playwright.once("close", (code) => resolve(code ?? 1));
  });

const { env, stop } = await startServers({
  logDirectory: results,
  interrupted,
});
try {
  interrupted.throwIfAborted();
  process.exitCode = await playwrightExitCode({
    ...env,
    E2E_RESULTS: results,
    PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: path.join(ALL_RESULTS, "last-run.json"),
  });
} finally {
  await stop();
}

if (process.exitCode === 0) {
  rmSync(results, { recursive: true, force: true });
} else {
  console.error(`server の log、trace、report: ${results}`);
}
