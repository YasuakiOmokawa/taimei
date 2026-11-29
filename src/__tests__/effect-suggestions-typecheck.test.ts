import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const TYPECHECK_TIMEOUT = 120_000;
const PROJECTS = ["tsconfig.json", "web/tsconfig.json"];

let tscPath: string | undefined;

const effectTsc = () => {
  if (tscPath === undefined) {
    const { status, stdout, stderr } = spawnSync(
      path.join(REPO_ROOT, "node_modules/.bin/effect-tsgo"),
      ["get-exe-path"],
      { encoding: "utf8", timeout: TYPECHECK_TIMEOUT },
    );
    if (status !== 0) {
      throw new Error(`effect-tsgo get-exe-path failed: ${stdout}${stderr}`);
    }
    tscPath = stdout.trim();
  }
  return tscPath;
};

const probeUnwrapping = (step: string) => `import { Effect } from "effect";

export const result = Effect.succeed(Effect.exit(Effect.succeed(1))).pipe(
  ${step},
);
`;

const typecheck = (project: string, source: string) => {
  const fixtureDir = mkdtempSync(path.join(tmpdir(), "taimei-suggestions-"));
  try {
    writeFileSync(path.join(fixtureDir, "probe.ts"), source);
    writeFileSync(
      path.join(fixtureDir, "tsconfig.json"),
      JSON.stringify({
        extends: path.join(REPO_ROOT, project),
        compilerOptions: { incremental: false, types: [] },
        include: ["probe.ts"],
        exclude: [],
      }),
    );
    symlinkSync(
      path.join(REPO_ROOT, "node_modules"),
      path.join(fixtureDir, "node_modules"),
    );
    const { status, stdout } = spawnSync(
      effectTsc(),
      ["--noEmit", "-p", "tsconfig.json"],
      { cwd: fixtureDir, encoding: "utf8", timeout: TYPECHECK_TIMEOUT },
    );
    return { status, stdout };
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
};

describe("Effect の言語サービスの勧めと型検査", () => {
  for (const project of PROJECTS) {
    it(
      `${project} の型検査は、勧めから外れた書き方 (中身をそのまま返す flatMap) を含む file を、終了コード 0 以外で落とし、勧めの規則の名前を出す`,
      () => {
        const { status, stdout } = typecheck(
          project,
          probeUnwrapping("Effect.flatMap((exit) => exit)"),
        );

        expect(status).not.toBe(0);
        expect(stdout).toContain("effect(flatMapIdentityToFlatten)");
      },
      TYPECHECK_TIMEOUT,
    );

    it(
      `${project} の型検査は、勧めのとおりに書いた同じ内容の file を、終了コード 0 で通し、何も出さない`,
      () => {
        expect(typecheck(project, probeUnwrapping("Effect.flatten"))).toEqual({
          status: 0,
          stdout: "",
        });
      },
      TYPECHECK_TIMEOUT,
    );
  }
});
