import { execFileSync } from "node:child_process";
import { TEST_DATABASE_URL } from "../src/services/__tests__/db/global-setup";

export const setup = () => {
  execFileSync("bun", ["poc/migrate.mjs", TEST_DATABASE_URL], {
    stdio: "inherit",
  });
};
