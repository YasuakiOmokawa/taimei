import { globSync, readFileSync } from "node:fs";
import path from "node:path";

const OUTSIDE_SOURCE = [
  "**/node_modules/**",
  "**/dist/**",
  "bundle/**",
  "e2e/**",
  ".claude/**",
];
const SWAPS_MODULES = /\bvi\.(mock|doMock|resetModules)\(/;
const IMPORTED = /\b(?:from|import)\s*\(?\s*"((?:\.{1,2}|@)\/[^"]+)"/g;

const importedPaths = (root: string, file: string, text: string) =>
  [...text.matchAll(IMPORTED)].map(([, specifier = ""]) =>
    specifier.startsWith("@/")
      ? path.join(root, specifier.slice(2))
      : path.resolve(path.dirname(file), specifier),
  );

const EXTENSION = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

const moduleOf = (file: string) =>
  file.replace(EXTENSION, "").replace(/\/index$/, "");

export const testsSwappingModules = (root: string): string[] => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}", {
    cwd: root,
    exclude: OUTSIDE_SOURCE,
  }).map((file) => {
    const absolute = path.join(root, file);
    const text = readFileSync(absolute, "utf8");
    return {
      file,
      module: moduleOf(absolute),
      swaps: SWAPS_MODULES.test(text),
      imports: importedPaths(root, absolute, text).map(moduleOf),
    };
  });
  const swapping = new Set(
    files.filter(({ swaps }) => swaps).map(({ module }) => module),
  );
  for (const module of swapping) {
    for (const importer of files) {
      if (importer.imports.includes(module)) {
        swapping.add(importer.module);
      }
    }
  }
  return files
    .filter(({ file, module }) => TEST_FILE.test(file) && swapping.has(module))
    .map(({ file }) => file)
    .toSorted();
};
