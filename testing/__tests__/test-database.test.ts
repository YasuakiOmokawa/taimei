import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

const PRINT_TARGET =
  'const { TEST_DATABASE_URL } = await import("./src/services/__tests__/db/global-setup.ts"); const url = new URL(TEST_DATABASE_URL); console.log(url.host + url.pathname);';

it("shell の DATABASE_URL に別の DB を入れても、DB の試験の接続先は test_db (localhost:5436/taimei_test) のまま", () => {
  const result = spawnSync("bun", ["-e", PRINT_TARGET], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL:
        "postgresql://postgres:password@staging.invalid:5432/neondb",
    },
  });

  expect(result.stdout.trim()).toBe("localhost:5436/taimei_test");
});
