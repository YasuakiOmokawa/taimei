import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config";

const root = path.resolve(__dirname, "..");

const SWAPS_MODULES = /vi\.(mock|doMock|resetModules)\(|from "\.\/world"/;

const swapsModules = globSync(
  "{src,db,testing,infra,scripts,lint,drizzle}/**/*.test.ts",
  {
    cwd: root,
  },
).filter((file) =>
  SWAPS_MODULES.test(readFileSync(path.join(root, file), "utf8")),
);

const [server, web] = base.test?.projects ?? [];

export default defineConfig({
  ...base,
  root,
  test: {
    ...base.test,
    projects: [
      mergeConfig(server as object, {
        root,
        test: { name: "server", isolate: false, exclude: swapsModules },
      }),
      mergeConfig(server as object, {
        root,
        test: { name: "server-isolated", include: swapsModules },
      }),
      mergeConfig(web as object, { test: { isolate: false } }),
    ],
  },
});
