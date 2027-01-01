import { readFileSync } from "node:fs";
import path from "node:path";
import { SemVer, SemVerRange } from "effect";
import { expect, it } from "vitest";
import manifest from "../../package.json";
import { repoFiles } from "./repo-files";

type Ranges = Readonly<Record<string, string>>;

type DependencyRanges = {
  readonly dependencies?: Ranges;
  readonly optionalDependencies?: Ranges;
  readonly peerDependencies?: Ranges;
};

const repoFile = (file: string) =>
  readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf8");

const lockedPackages: Readonly<
  Record<string, readonly [id: string, ...rest: readonly unknown[]]>
> = JSON.parse(repoFile("bun.lock").replaceAll(/,(?=\s*[\]}])/g, "")).packages;

const isDependencyRanges = (value: unknown): value is DependencyRanges =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const locked = Object.entries(lockedPackages).map(([entry, [id, ...rest]]) => {
  const ranges = rest.find(isDependencyRanges);
  if (ranges === undefined) {
    throw new Error(`bun.lock の ${id} に、依存の範囲を持つ要素が無い`);
  }
  const separator = id.indexOf("@", 1);
  const name = id.slice(0, separator);
  return { entry, name, version: id.slice(separator + 1), ranges };
});

const declared: Ranges = {
  ...manifest.dependencies,
  ...manifest.devDependencies,
};

const effectFamily = locked.filter(
  ({ name, ranges }) =>
    name === "effect" ||
    (name.startsWith("@effect/") &&
      ranges.peerDependencies?.effect !== undefined),
);

const EXACT_VERSION = /^\d+\.\d+\.\d+(-beta\.\d+)?$/;

it("package.json は effect・@effect/*・alchemy の package を範囲なしの版で宣言する (版を書き換えない限り、install でも bun update でも動かない)", () => {
  const pinned = Object.entries(declared).filter(([name]) =>
    /^(effect$|@effect\/|alchemy$|@alchemy\.run\/)/.test(name),
  );

  expect(pinned.length).toBeGreaterThan(3);
  expect(pinned.filter(([, version]) => !EXACT_VERSION.test(version))).toEqual(
    [],
  );
  expect(declared["@alchemy.run/cloudflare"]).toBe(declared.alchemy);
});

it("effect の系統 (effect と、effect を peer に持つ @effect/*) は、宣言も bun.lock の解決 (入れ子と間接の依存を含む) も effect と同じ版である (残った版は bun update <名前> で寄せる)", () => {
  const names = new Set(effectFamily.map(({ name }) => name));
  const declaredFamily = Object.entries(declared).filter(([name]) =>
    names.has(name),
  );

  expect(declaredFamily.length).toBeGreaterThan(1);
  expect(
    [
      ...declaredFamily,
      ...effectFamily.map(({ entry, version }) => [entry, version] as const),
    ].filter(([, version]) => version !== declared.effect),
  ).toEqual([]);
});

it("本番以外の package は SDK と同じ版に固定する (試験の環境と本番の client を同じ版で動かすため)", () => {
  const sdk = declared["@taimei-code/auth-client"];

  expect(sdk).toMatch(EXACT_VERSION);
  expect(declared["@taimei-code/auth-client-non-production"]).toBe(sdk);
});

it("install するのは公開から 7 日たった版だけで、例外は taimei-auth が内部で publish する SDK と本番以外の package だけである", () => {
  expect(
    repoFile("bunfig.toml")
      .split("\n")
      .filter((line) => line.startsWith("minimumReleaseAge")),
  ).toEqual([
    `minimumReleaseAge = ${7 * 24 * 60 * 60}`,
    'minimumReleaseAgeExcludes = ["@taimei-code/auth-client", "@taimei-code/auth-client-non-production"]',
  ]);
});

const githubLines = repoFiles(".github/*.yml").flatMap((file) =>
  repoFile(file)
    .split("\n")
    .map((line) => ({ file, line: line.trim() })),
);

it("依存を入れるのは setup の action だけで、lockfile を変えず、package の script を実行しない", () => {
  const install = "bun install --frozen-lockfile --ignore-scripts";

  expect(manifest.trustedDependencies).toEqual([]);
  expect(
    githubLines.filter(({ line }) =>
      /\b(bun|npm|pnpm|yarn) (add|ci|i|install)\b/.test(line),
    ),
  ).toEqual([
    {
      file: ".github/actions/setup/action.yml",
      line: `run: timeout 20 ${install} || ${install}`,
    },
  ]);
});

it("GitHub Actions の action は、repo の中のもののほかは commit SHA で固定する (tag は後から別の code を指せる)", () => {
  const used = githubLines.filter(({ line }) => /^(- )?uses:/.test(line));

  expect(used.length).toBeGreaterThan(5);
  expect(
    used.filter(({ line }) => !/uses: (\.\/|\S+@[0-9a-f]{40} )/.test(line)),
  ).toEqual([]);
});

const OUTSIDE_RANGE_EXCEPTIONS = {
  "ws <- miniflare (8.21.0)":
    "miniflare が exact で求める ws は GHSA-37g9-w4hg-h9qr (ws <8.23.0) の影響版なので、override で修正版に上げる",
};

const dependents: readonly { name: string; ranges: DependencyRanges }[] = [
  { name: "package.json", ranges: { dependencies: declared } },
  ...locked,
];

const pairsOutsideRange = (name: string) => {
  const override = lockedPackages[name];
  if (override === undefined) {
    throw new Error(`bun.lock に override の ${name} が無い`);
  }
  const version = SemVer.parseUnsafe(override[0].slice(name.length + 1));
  return dependents.flatMap(({ name: dependent, ranges }) =>
    [
      ranges.dependencies?.[name],
      ranges.optionalDependencies?.[name],
      ranges.peerDependencies?.[name],
    ]
      .filter((range) => range !== undefined)
      .filter(
        (range) =>
          !SemVerRange.matches(SemVerRange.parseUnsafe(range), version),
      )
      .map((range) => `${name} <- ${dependent} (${range})`),
  );
};

it("package.json の overrides が置く版が、依存元の宣言した範囲の外にある組は、理由を書いた例外の組だけである", () => {
  expect(
    new Set(Object.keys(manifest.overrides).flatMap(pairsOutsideRange)),
  ).toEqual(new Set(Object.keys(OUTSIDE_RANGE_EXCEPTIONS)));
});
