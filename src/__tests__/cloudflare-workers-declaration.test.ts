import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

const manifest: {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly devDependencies: Readonly<Record<string, string>>;
} = JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));

it("cloudflare:workers の型は src/cloudflare-workers.d.ts が使う型だけを書き、@cloudflare/workers-types を依存に入れない", () => {
  const declaration = readFileSync(
    path.join(REPO_ROOT, "src/cloudflare-workers.d.ts"),
    "utf8",
  );

  expect(declaration).toContain('declare module "cloudflare:workers"');
  expect(Object.keys(manifest.dependencies)).not.toContain(
    "@cloudflare/workers-types",
  );
  expect(Object.keys(manifest.devDependencies)).not.toContain(
    "@cloudflare/workers-types",
  );
});
