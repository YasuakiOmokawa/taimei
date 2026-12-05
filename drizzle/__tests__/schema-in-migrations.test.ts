import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const MIGRATIONS_DIR = path.join(REPO_ROOT, "drizzle");

const filesOf = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();

it("db/drizzle/schema.ts の変更は、どれも drizzle/ の migration に載っている (載っていなければ bunx drizzle-kit generate --name <slug> で作る。schema で表せない SQL は --custom で空の migration を作って書く。生成した文の順と CASCADE は手で直してよい)", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "drizzle-drift-"));
  try {
    cpSync(MIGRATIONS_DIR, scratch, {
      recursive: true,
      filter: (source) => !source.includes("__tests__"),
    });
    const before = filesOf(scratch);

    execFileSync(
      "bunx",
      [
        "drizzle-kit",
        "generate",
        "--dialect",
        "postgresql",
        "--schema",
        "./db/drizzle/schema.ts",
        "--out",
        path.relative(REPO_ROOT, scratch),
      ],
      { cwd: REPO_ROOT, stdio: "pipe" },
    );

    expect(filesOf(scratch)).toEqual(before);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 60_000);
