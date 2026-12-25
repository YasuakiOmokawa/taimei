import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const REPO_ROOT = path.join(import.meta.dirname, "../..");

type OxlintReport = {
  readonly diagnostics: readonly {
    readonly code: string;
    readonly filename: string;
    readonly message: string;
    readonly help?: string;
    readonly labels: readonly { readonly span: { readonly line: number } }[];
  }[];
};

type Diagnostic = { readonly line: number; readonly message: string };

export const writeFixtures = (
  fixtureDir: string,
  fixtures: Readonly<Record<string, string>>,
) => {
  for (const [file, source] of Object.entries(fixtures)) {
    mkdirSync(path.dirname(path.join(fixtureDir, file)), { recursive: true });
    writeFileSync(path.join(fixtureDir, file), source);
  }
};

export const oxlintDiagnosticsByFile = (
  fixtures: Readonly<Record<string, string>>,
  codePrefix = "",
): Readonly<Record<string, readonly Diagnostic[]>> => {
  const fixtureDir = mkdtempSync(path.join(tmpdir(), "taimei-oxlint-"));
  try {
    mkdirSync(path.join(fixtureDir, "lint"));
    for (const entry of [
      "oxlint.config.mts",
      "lint/oxlint-plugin.mts",
      "node_modules",
    ]) {
      symlinkSync(path.join(REPO_ROOT, entry), path.join(fixtureDir, entry));
    }
    writeFixtures(fixtureDir, fixtures);
    const run = spawnSync(
      path.join(REPO_ROOT, "node_modules/.bin/oxlint"),
      ["--disable-nested-config", "--format", "json", ...Object.keys(fixtures)],
      { cwd: fixtureDir, encoding: "utf8" },
    );
    if (!run.stdout.trimStart().startsWith("{")) {
      throw new Error(
        `oxlint が JSON を出さなかった (exit ${run.status}): ${run.stderr}`,
      );
    }
    const report: OxlintReport = JSON.parse(run.stdout);
    return Object.fromEntries(
      Object.keys(fixtures).map((file) => [
        file,
        report.diagnostics
          .filter(
            ({ filename, code }) =>
              filename === file && code.startsWith(codePrefix),
          )
          .flatMap(({ labels, message, help }) =>
            labels.map(({ span }) => ({
              line: span.line,
              message: `${message} ${help ?? ""}`,
            })),
          ),
      ]),
    );
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
};

export const sortedLines = (diagnostics: readonly Diagnostic[]) =>
  [...new Set(diagnostics.map(({ line }) => line))].sort(
    (left, right) => left - right,
  );

export const oxlintLinesByFile = (
  fixtures: Readonly<Record<string, string>>,
  codePrefix = "",
): Readonly<Record<string, readonly number[]>> =>
  Object.fromEntries(
    Object.entries(oxlintDiagnosticsByFile(fixtures, codePrefix)).map(
      ([file, diagnostics]) => [file, sortedLines(diagnostics)],
    ),
  );

export const oxlintLinesOf = (file: string, source: string, code: string) =>
  oxlintLinesByFile({ [file]: source }, code)[file] ?? [];
