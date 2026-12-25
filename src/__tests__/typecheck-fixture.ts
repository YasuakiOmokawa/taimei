import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { REPO_ROOT, writeFixtures } from "../../lint/__tests__/oxlint-fixture";

export const PROJECTS = ["tsconfig.json", "web/tsconfig.json"] as const;

const PROBE_PROJECT = "tsconfig.probe.json";

export const TYPECHECK_TIMEOUT = 120_000;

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

export const typecheck = (
  project: (typeof PROJECTS)[number],
  sourceByFile: Readonly<Record<string, string>>,
) => {
  const fixtureDir = mkdtempSync(path.join(tmpdir(), "taimei-typecheck-"));
  try {
    mkdirSync(path.join(fixtureDir, "web"));
    for (const config of PROJECTS) {
      copyFileSync(path.join(REPO_ROOT, config), path.join(fixtureDir, config));
    }
    writeFixtures(fixtureDir, sourceByFile);
    writeFileSync(
      path.join(fixtureDir, PROBE_PROJECT),
      JSON.stringify({
        extends: `./${project}`,
        compilerOptions: { incremental: false, types: [] },
        include: Object.keys(sourceByFile),
        exclude: [],
      }),
    );
    symlinkSync(
      path.join(REPO_ROOT, "node_modules"),
      path.join(fixtureDir, "node_modules"),
    );
    const { status, stdout } = spawnSync(
      effectTsc(),
      ["--noEmit", "-p", PROBE_PROJECT],
      { cwd: fixtureDir, encoding: "utf8", timeout: TYPECHECK_TIMEOUT },
    );
    return { status, stdout };
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
};
