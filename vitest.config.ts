import path from "node:path";
import { defineConfig } from "vitest/config";
import { testsSwappingModules } from "./scripts/tests-swapping-modules";

const swappingModules = testsSwappingModules(__dirname);
const ofWeb = (file: string) => file.startsWith("web/");

const server = {
  extends: true,
  resolve: {
    alias: [
      { find: "@", replacement: __dirname },
      {
        find: "cloudflare:workers",
        replacement: path.join(
          __dirname,
          "src/__tests__/cloudflare-workers.ts",
        ),
      },
    ],
  },
} as const;

const serverTest = {
  globalSetup: ["./src/services/__tests__/db/global-setup.ts"],
};

const restoredForNextFile = {
  setupFiles: [
    path.join(__dirname, "scripts/restore-timers-after-each-test.ts"),
  ],
  unstubEnvs: true,
  unstubGlobals: true,
};

const web = { extends: "./web/vite.config.ts" } as const;
const webTest = {
  root: __dirname,
  environment: "node",
  globals: true,
  ...restoredForNextFile,
} as const;

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    ...restoredForNextFile,
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dump/**",
      "**/.{git,cache,output,temp,wrangler}/**",
      "**/e2e/**",
      ".claude/**",
      ".code-proof/**",
    ],
    projects: [
      {
        ...server,
        test: {
          ...serverTest,
          name: "server",
          isolate: false,
          exclude: ["web/**", ...swappingModules],
        },
      },
      {
        ...server,
        test: {
          ...serverTest,
          name: "server-swapping-modules",
          include: swappingModules.filter((file) => !ofWeb(file)),
        },
      },
      {
        ...web,
        test: {
          ...webTest,
          name: "web",
          isolate: false,
          include: ["web/src/**/*.test.ts"],
          exclude: swappingModules,
        },
      },
      {
        ...web,
        test: {
          ...webTest,
          name: "web-swapping-modules",
          include: swappingModules.filter(ofWeb),
        },
      },
    ],
  },
});
