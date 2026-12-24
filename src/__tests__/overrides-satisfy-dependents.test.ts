import { readFileSync } from "node:fs";
import path from "node:path";
import { SemVer, SemVerRange } from "effect";
import { describe, expect, it } from "vitest";
import manifest from "../../package.json";

type Ranges = Readonly<Record<string, string>>;

type DependencyRanges = {
  readonly dependencies?: Ranges;
  readonly optionalDependencies?: Ranges;
  readonly peerDependencies?: Ranges;
};

type LockedPackage = readonly [id: string, ...rest: readonly unknown[]];

type OverrideName = keyof typeof manifest.overrides;

type OutsidePair = `${OverrideName} <- ${string} (${string})`;

const OUTSIDE_RANGE_EXCEPTIONS: Readonly<Record<OutsidePair, string>> = {
  "ws <- miniflare (8.21.0)":
    "miniflare が exact で求める ws は GHSA-37g9-w4hg-h9qr (ws <8.23.0) の影響版なので、override で修正版に上げる",
};

const lockfile = readFileSync(
  path.resolve(import.meta.dirname, "../../bun.lock"),
  "utf8",
);

const lockedPackages: Readonly<Record<string, LockedPackage>> = JSON.parse(
  lockfile.replaceAll(/,(?=\s*[\]}])/g, ""),
).packages;

const splitId = (id: string) => {
  const separator = id.indexOf("@", 1);
  return { name: id.slice(0, separator), version: id.slice(separator + 1) };
};

const isDependencyRanges = (value: unknown): value is DependencyRanges =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const declaredRangesOf = (name: string, ranges: DependencyRanges) =>
  [
    ranges.dependencies?.[name],
    ranges.optionalDependencies?.[name],
    ranges.peerDependencies?.[name],
  ].filter((range) => range !== undefined);

const dependents = [
  {
    dependent: "package.json",
    ranges: {
      dependencies: { ...manifest.dependencies, ...manifest.devDependencies },
    },
  },
  ...Object.values(lockedPackages).map(([id, ...rest]) => {
    const ranges = rest.find(isDependencyRanges);
    if (ranges === undefined) {
      throw new Error(`bun.lock の ${id} に、依存の範囲を持つ要素が無い`);
    }
    return { dependent: splitId(id).name, ranges };
  }),
];

const pairsOutsideRange = (name: OverrideName): readonly OutsidePair[] => {
  const locked = lockedPackages[name];
  if (locked === undefined) {
    throw new Error(`bun.lock に override の ${name} が無い`);
  }
  const version = SemVer.parseUnsafe(splitId(locked[0]).version);
  return dependents.flatMap(({ dependent, ranges }) =>
    declaredRangesOf(name, ranges)
      .filter(
        (range) =>
          !SemVerRange.matches(SemVerRange.parseUnsafe(range), version),
      )
      .map((range) => `${name} <- ${dependent} (${range})` as const),
  );
};

describe("package.json の overrides が置く版", () => {
  it("依存元が宣言した範囲の外にある組は、理由を書いた例外の組だけである", () => {
    const names = Object.keys(manifest.overrides) as OverrideName[];

    expect(new Set(names.flatMap(pairsOutsideRange))).toEqual(
      new Set(Object.keys(OUTSIDE_RANGE_EXCEPTIONS)),
    );
  });
});
