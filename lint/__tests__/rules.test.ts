import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { repoFiles } from "../../src/__tests__/repo-files";
import { type Example, RULES, type Rule } from "../oxlint-plugin.mjs";

const OUTSIDE_CANDIDATES = [
  "probe.ts",
  "scripts/probe.ts",
  "e2e/tests/probe.ts",
  "web/probe.ts",
];

const pathMatching = (glob: string) =>
  glob
    .replaceAll("**/", "")
    .replace(/\*\*$/, "probe.ts")
    .replaceAll("*", "probe");

const expectationsOf = ([name, rule]: [string, Rule]) => {
  const inside = rule.in.map(pathMatching);
  const [first = ""] = inside;
  const [violation] = rule.bad;
  const source = typeof violation === "string" ? violation : violation.code;
  const fixture = (
    example: Example,
    flagged: boolean,
    defaultPath: string = first,
  ) => ({
    name,
    flagged,
    ...(typeof example === "string"
      ? { at: defaultPath, code: example }
      : example),
  });
  return [
    ...rule.bad.map((example) => fixture(example, true)),
    ...inside.slice(1).map((at) => fixture(source, true, at)),
    ...(rule.ok ?? []).map((example) => fixture(example, false)),
    ...[
      ...(rule.except ?? []).map(pathMatching),
      ...OUTSIDE_CANDIDATES.filter(
        (file) => !rule.in.some((glob) => path.matchesGlob(file, glob)),
      ),
    ].map((at) => fixture(source, false, at)),
  ];
};

it("規則の例外は、どれも今ある file を指す (無い file を残すと、後でその名前で作った file が、理由なく規則から外れる)", () => {
  const files = repoFiles(".");

  expect(
    Object.entries(RULES).flatMap(([name, { except = [] }]) =>
      except
        .filter((glob) => !files.some((file) => path.matchesGlob(file, glob)))
        .map((glob) => `${name}: ${glob}`),
    ),
  ).toEqual([]);
});

const taimeiCodesOf = (files: Readonly<Record<string, string>>) => {
  const root = mkdtempSync(path.join(tmpdir(), "taimei-oxlint-"));
  try {
    for (const entry of ["oxlint.config.mts", "lint", "node_modules"]) {
      symlinkSync(path.resolve(entry), path.join(root, entry));
    }
    for (const [file, code] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), `${code}\n`);
    }
    const run = spawnSync(
      "node_modules/.bin/oxlint",
      ["--disable-nested-config", "--format", "json", ...Object.keys(files)],
      { cwd: root, encoding: "utf8", maxBuffer: 2 ** 26 },
    );
    const { diagnostics } = JSON.parse(run.stdout) as {
      diagnostics: readonly { code: string; filename: string }[];
    };
    return diagnostics.map(({ code, filename }) => `${filename} ${code}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

it("規則の bad は、範囲の中の path でその規則が 1 回指摘し、ok・except の path・範囲の外の path では指摘しない", () => {
  const examplesAt: Record<string, number> = {};
  const expectations = Object.entries(RULES)
    .flatMap(expectationsOf)
    .map((expected, index) => {
      const file = expected.at.replace("probe", `probe${index}`);
      examplesAt[file] = (examplesAt[file] ?? 0) + 1;
      return { ...expected, file, round: examplesAt[file] };
    });
  const rounds = Object.values(
    Object.groupBy(expectations, ({ round }) => round),
  );

  expect(
    rounds.flatMap((examples = []) => {
      const found = taimeiCodesOf(
        Object.fromEntries(examples.map(({ file, code }) => [file, code])),
      );
      return examples.filter(({ name, file, flagged }) => {
        const times = found.filter(
          (each) => each === `${file} taimei(${name})`,
        );
        return times.length !== (flagged ? 1 : 0);
      });
    }),
  ).toEqual([]);
}, 60_000);

const STRING_LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

const SUPPRESSION_OTHER_THAN_NEXT_LINE =
  /\/[/*][\s*]*(?:oxlint|eslint)-(?:disable|enable)(?!-next-line)/;

const withoutStrings = (source: string) =>
  source
    .split("\n")
    .map((line) => line.replace(STRING_LITERAL, '""'))
    .join("\n");

it("追跡中の file に、次の行より広いか行末の lint の抑止が無い (file 全体の抑止は規則自身も黙らせるので、oxlint の外で見る)", () => {
  const sources = repoFiles().filter((file) => /\.[cm]?[jt]sx?$/.test(file));

  expect(
    sources.filter((file) =>
      SUPPRESSION_OTHER_THAN_NEXT_LINE.test(
        withoutStrings(readFileSync(file, "utf8")),
      ),
    ),
  ).toEqual([]);
});
