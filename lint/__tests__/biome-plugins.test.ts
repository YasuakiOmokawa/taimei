import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const REPO_ROOT = path.join(import.meta.dirname, "../..");

const pluginMessagesOf = (dirLikeInRepo: string, source: string) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "biome-fixture-"));
  try {
    const dir = path.join(scratch, dirLikeInRepo);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "fixture.ts");
    writeFileSync(file, source);
    const { stdout } = spawnSync(
      "bunx",
      ["biome", "lint", `--config-path=${REPO_ROOT}`, "--reporter=json", file],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    const report: {
      diagnostics: ReadonlyArray<{ category: string; message: string }>;
    } = JSON.parse(stdout);
    return report.diagnostics
      .filter(({ category }) => category === "plugin")
      .map(({ message }) => message);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

it("試験でアプリのコードに { db: tx } と superuser の tx を渡すと、Biome の plugin が taimei_app の role の db を使うよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/lib/__tests__",
      "export const run = (purge: (args: { db: unknown }) => void, tx: unknown) => purge({ db: tx });\n",
    ),
  ).toEqual([expect.stringContaining("asAppRole")]);
});

it("src と db に Repository の名前の宣言を書くと、Biome の plugin が Service から Db を直接使うよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/services",
      "export class TeamRepository {}\nexport const skillRepositories = [];\n",
    ),
  ).toEqual([
    expect.stringContaining("Repository 層は作らない"),
    expect.stringContaining("Repository 層は作らない"),
  ]);
});
