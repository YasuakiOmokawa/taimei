import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../../package.json";

const lockfile = readFileSync(
  path.resolve(import.meta.dirname, "../../bun.lock"),
  "utf8",
);

const declaredEffect = manifest.dependencies.effect;

type NestedEntry =
  `${keyof typeof manifest.devDependencies}/@effect/${string}@${string}`;

const FOLDKIT_PLUGIN_RANGE =
  "@foldkit/vite-plugin が ~4.1.0 で求める。Foldkit の版は effect/ui への移行が終わるまで変えないので、plugin を消す時に一緒に消える (#756 の T-31)";

const OTHER_VERSION_EXCEPTIONS: Readonly<Record<NestedEntry, string>> = {
  "@foldkit/vite-plugin/@effect/platform-node@4.1.5": FOLDKIT_PLUGIN_RANGE,
  "@foldkit/vite-plugin/@effect/platform-node-shared@4.1.5":
    FOLDKIT_PLUGIN_RANGE,
};

const effectFamilyEntries = [
  ...lockfile.matchAll(/^ {4}"([^"]+)": \["(@?[^@"]+)@([^"]+)".*$/gm),
]
  .map(([line, entry, name, version]) => ({ line, entry, name, version }))
  .filter(
    ({ line, name }) =>
      name === "effect" ||
      (name?.startsWith("@effect/") &&
        /"peerDependencies": \{[^}]*"effect":/.test(line)),
  );

const effectFamilyNames = new Set(effectFamilyEntries.map(({ name }) => name));

describe("effect の系統 (effect と、effect を peer に持つ @effect/*) の版", () => {
  it("package.json は effect・Foldkit・@effect/tsgo を範囲なしの版で宣言する (版を書き換えない限り、install でも bun update でも動かない)", () => {
    const declared = Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    }).filter(([name]) =>
      /^(@effect\/|@foldkit\/|(effect|foldkit)$)/.test(name),
    );

    expect(declared.length).toBeGreaterThan(1);
    expect(
      declared.filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version)),
    ).toEqual([]);
  });

  it("package.json が宣言する effect の系統は、すべて effect と同じ版を宣言する", () => {
    const declared = Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    }).filter(([name]) => effectFamilyNames.has(name));

    expect(declared.length).toBeGreaterThan(1);
    expect(
      declared.filter(([, version]) => version !== declaredEffect),
    ).toEqual([]);
  });

  it("bun.lock が解決する effect の系統は、入れ子と間接の依存を含め、理由を書いた例外の entry を除いて effect と同じ版である (残った版は bun update <名前> で寄せる)", () => {
    expect(
      effectFamilyEntries
        .filter(({ version }) => version !== declaredEffect)
        .map(({ entry, version }) => `${entry}@${version}`)
        .sort(),
    ).toEqual(Object.keys(OTHER_VERSION_EXCEPTIONS).sort());
  });
});
