import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { testsSwappingModules } from "../tests-swapping-modules";

const swapping = (name: string) => `vi.${name}("./x", () => ({}));`;

it("module を差し替える試験と、差し替える helper を直か間に挟んで import する試験だけを選ぶ", () => {
  const root = mkdtempSync(path.join(tmpdir(), "swapping-"));
  const files = {
    "src/__tests__/mock.test.ts": swapping("mock"),
    "src/__tests__/do-mock.test.ts": swapping("doMock"),
    "src/__tests__/reset.test.ts": swapping("resetModules"),
    "src/__tests__/helper.ts": swapping("mock"),
    "src/__tests__/between.ts": 'export * from "./helper";',
    "src/__tests__/relative.test.ts": 'import { a } from "./helper";',
    "db/__tests__/alias.test.ts": 'import "@/src/__tests__/helper";',
    "db/__tests__/dynamic.test.ts": 'await import("@/src/__tests__/between");',
    "src/__tests__/named.spec.tsx": swapping("mock"),
    "testing/fake/index.ts": swapping("mock"),
    "testing/__tests__/index.test.mts": 'import "../fake";',
    "src/__tests__/plain.test.ts": 'import { a } from "../a"; vi.fn();',
    "src/__tests__/spy.test.ts": 'vi.spyOn(console, "log");',
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }

  const selected = testsSwappingModules(root);
  rmSync(root, { recursive: true });

  expect(selected).toEqual([
    "db/__tests__/alias.test.ts",
    "db/__tests__/dynamic.test.ts",
    "src/__tests__/do-mock.test.ts",
    "src/__tests__/mock.test.ts",
    "src/__tests__/named.spec.tsx",
    "src/__tests__/relative.test.ts",
    "src/__tests__/reset.test.ts",
    "testing/__tests__/index.test.mts",
  ]);
});
