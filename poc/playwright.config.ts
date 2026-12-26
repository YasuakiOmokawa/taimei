import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const APP_URL = "http://app.taimei-code.localhost:3001";
const AUTH_URL = "http://auth.taimei-code.localhost:3100";
const OWNER = "postgres://postgres:password@127.0.0.1:5436";
const APP_ROLE = "postgres://taimei_app:taimei_app@127.0.0.1:5436";
const cwd = path.resolve(__dirname, "..");

process.env.APP_BASE_URL = APP_URL;
process.env.AUTH_BASE_URL = AUTH_URL;
process.env.APP_DATABASE_URL = `${OWNER}/e2e_app`;

export default defineConfig({
  testDir: "../e2e/tests",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  forbidOnly: true,
  retries: 2,
  workers: 1,
  reporter: [["list"], ["./at-reporter.ts"]],
  webServer: [
    {
      name: "auth",
      stdout: "pipe",
      command: "bun poc/auth-server.mjs",
      url: "http://127.0.0.1:3100/health",
      cwd,
      env: { DATABASE_URL: `${OWNER}/e2e_auth` },
    },
    {
      name: "app",
      stdout: "pipe",
      command: "bash poc/app-server.sh",
      url: "http://127.0.0.1:3001/",
      cwd,
      env: {
        MIGRATION_DATABASE_URL: `${OWNER}/e2e_app`,
        DATABASE_URL: `${APP_ROLE}/e2e_app`,
        PORT: "3001",
        LOCAL_UPSTREAM: new URL(APP_URL).host,
        AUTH_URL,
        AUTH_SERVICE_URL: AUTH_URL,
      },
    },
  ],
  use: { baseURL: APP_URL, trace: "on-first-retry" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(existsSync("/opt/google/chrome/chrome") && { channel: "chrome" }),
        launchOptions: {
          args: [
            `--host-resolver-rules=MAP ${new URL(APP_URL).hostname} 127.0.0.1, MAP * ~NOTFOUND`,
          ],
        },
      },
    },
  ],
});
