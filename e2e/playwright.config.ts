import { defineConfig, devices } from "@playwright/test";
import {
  RELEASING_EFFECT_UI_DASHBOARD,
  UNMIGRATED_TAGS,
} from "./tests/utils/tags";

const CHROMIUM_REACHING_ONLY_APP = {
  ...devices["Desktop Chrome"],
  launchOptions: {
    args: [
      "--host-resolver-rules=MAP app.taimei-code.localhost e2e-application, MAP * ~NOTFOUND",
    ],
  },
};

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  ...(process.env.CI ? { workers: 1 } : {}),
  reporter: process.env.CI
    ? [["html", { open: "never" }]]
    : [["html", { host: "0.0.0.0", port: "9323", open: "always" }]],
  use: {
    baseURL: process.env.APP_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: CHROMIUM_REACHING_ONLY_APP },
    {
      name: "chromium-effect-ui",
      use: {
        ...CHROMIUM_REACHING_ONLY_APP,
        extraHTTPHeaders: RELEASING_EFFECT_UI_DASHBOARD,
      },
      grepInvert: ["@public", ...UNMIGRATED_TAGS].map(
        (tag) => new RegExp(`${tag}(?![\\w-])`),
      ),
      testIgnore: ["public.spec.ts", "dashboard-parity.spec.ts"],
    },
  ],
});
