import { defineConfig, devices } from "@playwright/test";

const { APP_BASE_URL, E2E_RESULTS } = process.env;
if (APP_BASE_URL === undefined || E2E_RESULTS === undefined) {
  throw new Error("e2e は bun run e2e で流す (e2e/README.md)");
}

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  outputDir: `${E2E_RESULTS}/failures`,
  fullyParallel: true,
  forbidOnly: true,
  retries: 2,
  globalTimeout: 180_000,
  workers: 4,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: `${E2E_RESULTS}/report` }],
  ],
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
