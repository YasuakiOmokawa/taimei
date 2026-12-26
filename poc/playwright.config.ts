import { defineConfig, devices } from "@playwright/test";

const APP_BASE_URL = process.env.APP_BASE_URL ?? "";

export default defineConfig({
  testDir: "../e2e/tests",
  testMatch: "*.spec.ts",
  outputDir: process.env.E2E_OUTPUT ?? "../e2e/test-results",
  fullyParallel: true,
  forbidOnly: true,
  retries: 2,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: APP_BASE_URL, trace: "on-first-retry" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          args: [
            `--host-resolver-rules=MAP ${new URL(APP_BASE_URL).hostname} 127.0.0.1, MAP * ~NOTFOUND`,
          ],
        },
      },
    },
  ],
});
