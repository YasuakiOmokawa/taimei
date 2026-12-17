import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

const SCANNED_DIRECTORIES = [
  "db/",
  "src/",
  "infra/",
  "testing/",
  "scripts/",
  "lint/",
];

const COMMENT_START = /(^|\s)(\/\/|\/\*)/;

const DIRECTIVES = [
  /^\/\/\s*biome-ignore\b/,
  /^\/\/\s*@ts-expect-error\b/,
  /^\/\/\s*oxlint-disable/,
  /^\/\/\/\s*<reference\b/,
  /^\/\*\*\s*@effect-leakable-service\s*\*\/$/,
  /^\/\/\s*(ponytail|shortcut):/,
];

const STRING_LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

const blankStringLiterals = (text: string) =>
  text.replace(
    STRING_LITERAL,
    (literal) => `${literal[0]}${"_".repeat(literal.length - 2)}${literal[0]}`,
  );

const nonDirectiveCommentsOf = (source: string) =>
  source.split("\n").flatMap((text, index) => {
    const start = COMMENT_START.exec(blankStringLiterals(text));
    if (!start) return [];
    const comment = text.slice(start.index + (start[1]?.length ?? 0)).trim();
    return DIRECTIVES.some((directive) => directive.test(comment))
      ? []
      : [{ line: index + 1, comment }];
  });

const isScannedFile = (file: string) =>
  SCANNED_DIRECTORIES.some((directory) => file.startsWith(directory)) &&
  !file.split("/").includes("__tests__") &&
  /\.(ts|mts)$/.test(file);

const nonTestSourceFiles = () =>
  execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: REPO_ROOT, encoding: "utf8" },
  )
    .split("\0")
    .filter(
      (file) => isScannedFile(file) && existsSync(path.join(REPO_ROOT, file)),
    );

const commentsOfFile = (file: string) =>
  nonDirectiveCommentsOf(readFileSync(path.join(REPO_ROOT, file), "utf8")).map(
    ({ line, comment }) => `${file}:${line}: ${comment}`,
  );

describe("コメントを書けるのは directive だけ", () => {
  it("db・src・infra・testing・scripts・lint の test でない TypeScript は、directive 以外のコメントを持たない (web/ は oxlint の taimei/no-code-comment が見る)", () => {
    expect(nonTestSourceFiles().flatMap(commentsOfFile)).toEqual([]);
  });

  it("行頭・行末・block のコメントを見つけ、directive と文字列の中の // は見逃す", () => {
    const source = [
      "// 行頭のコメント",
      "const a = 1; // 行末のコメント",
      "/* block */",
      "/** JSDoc */",
      "// biome-ignore lint/style/noRestrictedImports: 理由",
      "// @ts-expect-error 理由",
      "// oxlint-disable-next-line no-var",
      '/// <reference types="x" />',
      "/** @effect-leakable-service */",
      "// ponytail: 近道とその限界を残す印",
      "const e = 1; // shortcut: 行末の近道の印",
      "// ponytail の後ろに : が無いコメント",
      'const b = url.startsWith("//");',
      'const c = "https://example.com";',
      'const d = "文字列の中の // や /* は" + x;',
    ].join("\n");

    expect(nonDirectiveCommentsOf(source)).toEqual([
      { line: 1, comment: "// 行頭のコメント" },
      { line: 2, comment: "// 行末のコメント" },
      { line: 3, comment: "/* block */" },
      { line: 4, comment: "/** JSDoc */" },
      { line: 12, comment: "// ponytail の後ろに : が無いコメント" },
    ]);
  });
});
