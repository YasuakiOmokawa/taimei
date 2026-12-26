import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "vite";
import { prerender } from "./start";

const reportFailure = (error: unknown) =>
  console.error("画面を反映できない。前の画面を配り続ける\n", error);

export const rebuildWebOnChange = async (
  started: AsyncDisposableStack,
  served: string,
) => {
  const built = mkdtempSync(path.join(tmpdir(), "taimei-web-"));
  started.defer(() => rmSync(built, { recursive: true, force: true }));
  const watcher = await build({
    configFile: "web/vite.config.ts",
    logLevel: "warn",
    build: { outDir: built, emptyOutDir: true, watch: {} },
  });
  if (!("on" in watcher)) {
    throw new Error("vite が watch で始まらない");
  }
  started.defer(() => watcher.close());

  const serveBuilt = async () => {
    await prerender(built);
    cpSync(built, served, { recursive: true });
    console.log(`画面を反映した (${new Date().toLocaleTimeString("ja-JP")})`);
  };
  watcher.on("event", async (event) => {
    if (event.code === "ERROR") {
      reportFailure(event.error);
    }
    if (event.code === "BUNDLE_END") {
      await event.result.close();
      await serveBuilt().catch(reportFailure);
    }
  });
};
