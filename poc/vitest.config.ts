import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(__dirname, "..");

const SWAPS_MODULES = /vi\.(mock|doMock|resetModules)\(|from "\.\/world"/;

const swapsModules = globSync("**/*.test.ts", {
  cwd: root,
  exclude: ["node_modules/**", "e2e/**", "web/**"],
}).filter((file) =>
  SWAPS_MODULES.test(readFileSync(path.join(root, file), "utf8")),
);

const serverModules = {
  alias: [
    { find: "@", replacement: root },
    {
      find: "cloudflare:workers",
      replacement: path.join(root, "src/__tests__/cloudflare-workers.ts"),
    },
  ],
};

export default defineConfig({
  root,
  test: {
    environment: "node",
    globals: true,
    maxWorkers: 4,
    globalSetup: ["./poc/global-setup.ts"],
    projects: [
      {
        extends: true,
        resolve: serverModules,
        test: {
          name: "server",
          isolate: false,
          include: ["{src,db,testing,infra,scripts,lint,drizzle}/**/*.test.ts"],
          exclude: swapsModules,
        },
      },
      {
        extends: true,
        resolve: serverModules,
        test: { name: "server-swaps-modules", include: swapsModules },
      },
      {
        extends: "./web/vite.config.ts",
        test: {
          name: "web",
          root,
          globals: true,
          isolate: false,
          include: ["web/src/**/*.test.ts"],
        },
      },
    ],
  },
});
