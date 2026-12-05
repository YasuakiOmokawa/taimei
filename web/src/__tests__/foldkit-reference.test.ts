import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const SUBTREE_PACKAGE_DIRS: Readonly<Record<string, string>> = {
  foldkit: "foldkit",
  "@foldkit/ui": "ui",
};

type Manifest = {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly devDependencies: Readonly<Record<string, string>>;
};
type Versioned = { readonly version: string };

const readRepoFile = (file: string) =>
  readFileSync(path.join(REPO_ROOT, file), "utf8");

const manifest: Manifest = JSON.parse(readRepoFile("package.json"));
const installed = { ...manifest.devDependencies, ...manifest.dependencies };
const installedFoldkitVersion = installed.foldkit ?? "";

const subtreePackage = (packageDir: string): Versioned =>
  JSON.parse(readRepoFile(`repos/foldkit/packages/${packageDir}/package.json`));

const referenceLock: Versioned = JSON.parse(
  readRepoFile("scripts/foldkit-reference.lock.json"),
);

describe("agent が読む Foldkit の参照は、入れた版と一致する (ずれたら bash scripts/update-foldkit-reference.sh で取り直す)", () => {
  it("package.json の foldkit は範囲を持たない版で固定する", () => {
    expect(installedFoldkitVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(
    Object.entries(SUBTREE_PACKAGE_DIRS).filter(
      ([packageName]) => packageName in installed,
    ),
  )("repos/foldkit の %s は、入れた版と一致する", (packageName, packageDir) => {
    expect(subtreePackage(packageDir).version).toBe(installed[packageName]);
  });

  it("repos/foldkit を取り直した版は、入れた版と一致する", () => {
    expect(referenceLock.version).toBe(installedFoldkitVersion);
  });

  it.each(["FOLDKIT.md", "web/FOLDKIT.md", "web/.mcp.json"])(
    "Foldkit の scaffold が置く %s を repo に持ち込まない",
    (file) => {
      expect(existsSync(path.join(REPO_ROOT, file))).toBe(false);
    },
  );

  it("repo の .mcp.json に Foldkit の DevTools の MCP server を足さない", () => {
    expect(readRepoFile(".mcp.json")).not.toMatch(/foldkit/i);
  });
});
