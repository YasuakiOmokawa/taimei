import { defineConfig, devices } from "@playwright/test";
import { APP_OWNER_DATABASE_URL, APP_URL, AUTH_URL } from "./servers";

process.env.APP_BASE_URL = APP_URL;
process.env.AUTH_BASE_URL = AUTH_URL;
process.env.APP_DATABASE_URL = APP_OWNER_DATABASE_URL;

export default defineConfig({
  testDir: "../e2e/tests",
  testMatch: "*.spec.ts",
  outputDir: "../e2e/test-results",
  fullyParallel: true,
  forbidOnly: true,
  retries: 2,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: APP_URL, trace: "on-first-retry" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          args: [
            `--host-resolver-rules=MAP ${new URL(APP_URL).hostname} 127.0.0.1, MAP * ~NOTFOUND`,
          ],
        },
      },
    },
  ],
});
