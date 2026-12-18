import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./oxlint-fixture";

const STRING_LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

const blankStringLiterals = (text: string) =>
  text.replace(
    STRING_LITERAL,
    (literal) => `${literal[0]}${"_".repeat(literal.length - 2)}${literal[0]}`,
  );

const LINT_SUPPRESSION = /(\/\/|\/\*)\s*(oxlint|eslint)-(disable|enable)/;

const RULE_NAME = String.raw`[\w@][\w@/-]*`;

const SUPPRESSION_WITH_RULE_AND_REASON = new RegExp(
  `^\\s*// oxlint-disable-next-line (${RULE_NAME}(?:, ${RULE_NAME})*) -- \\S`,
);

const RULES_LIFTED_ONLY_BY_CONFIG = [
  "no-restricted-imports",
  "disable-directive-names-rule-and-reason",
];

const isWellFormedSuppression = (text: string) => {
  const listed = SUPPRESSION_WITH_RULE_AND_REASON.exec(text)?.[1];
  return (
    listed !== undefined &&
    !listed
      .split(", ")
      .some((name) =>
        RULES_LIFTED_ONLY_BY_CONFIG.some(
          (rule) => name === rule || name.endsWith(`/${rule}`),
        ),
      )
  );
};

const BLOCK_COMMENT = /\/\*([\s\S]*?)\*\//g;

const SUPPRESSION_IN_BLOCK = /^[\s*]*(oxlint|eslint)-(disable|enable)/;

const lineOf = (text: string, offset: number) =>
  text.slice(0, offset).split("\n").length;

const misformedSuppressionsOf = (source: string) => {
  const lines = source.split("\n");
  const code = lines.map(blankStringLiterals);
  const misformedLines = new Set([
    ...code.flatMap((text, index) =>
      LINT_SUPPRESSION.test(text) && !isWellFormedSuppression(text)
        ? [index + 1]
        : [],
    ),
    ...[...code.join("\n").matchAll(BLOCK_COMMENT)].flatMap((block) =>
      SUPPRESSION_IN_BLOCK.test(block[1] ?? "")
        ? [lineOf(code.join("\n"), block.index)]
        : [],
    ),
  ]);
  return [...misformedLines]
    .sort((left, right) => left - right)
    .map((line) => ({ line, text: lines[line - 1]?.trim() ?? "" }));
};

const LINTED_SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;

const lintedSourceFiles = () =>
  execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: REPO_ROOT, encoding: "utf8" },
  )
    .split("\0")
    .filter(
      (file) =>
        LINTED_SOURCE.test(file) &&
        !file.startsWith("repos/") &&
        existsSync(path.join(REPO_ROOT, file)),
    );

describe("lint の例外は、外す行の上の // oxlint-disable-next-line <rule> -- <理由> だけ", () => {
  it("repo の file は、ほかの形の lint の抑止を持たない (file 全体の /* oxlint-disable */ は oxlint の rule 自身も黙らせるので、oxlint の外で見る)", () => {
    expect(
      lintedSourceFiles().flatMap((file) =>
        misformedSuppressionsOf(
          readFileSync(path.join(REPO_ROOT, file), "utf8"),
        ).map(({ line, text }) => `${file}:${line}: ${text}`),
      ),
    ).toEqual([]);
  });

  it("file・範囲・行末・複数行の block の抑止、eslint の抑止、rule か理由の無い抑止、設定でしか外さない rule (no-restricted-imports とこの検査の rule、別名を含む) の抑止を見つけ、文字列の中の抑止は見逃す", () => {
    const source = [
      "/* oxlint-disable */",
      "// oxlint-disable no-var",
      "// oxlint-enable no-var",
      "const a = 1; // oxlint-disable-line no-var",
      "// eslint-disable-next-line no-var -- 理由",
      "/* eslint-disable no-var */",
      "// oxlint-disable-next-line no-var",
      "// oxlint-disable-next-line -- 理由",
      "// oxlint-disable-next-line no-var -- 理由",
      "// oxlint-disable-next-line no-var, taimei/no-switch -- 理由",
      'const b = "// oxlint-disable no-var";',
      "/*",
      "  oxlint-disable",
      "*/",
      "/*",
      " * eslint-disable no-var",
      " */",
      "const c = 1; // oxlint-disable-next-line no-var -- 理由",
      "// oxlint-disable-next-line no-restricted-imports, -- -- 理由",
      "// oxlint-disable-next-line eslint/no-restricted-imports -- 理由",
      "// oxlint-disable-next-line taimei/disable-directive-names-rule-and-reason -- 理由",
    ].join("\n");

    expect(misformedSuppressionsOf(source).map(({ line }) => line)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 12, 15, 18, 19, 20, 21,
    ]);
  });
});
