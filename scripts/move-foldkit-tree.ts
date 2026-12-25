import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { type ESTree, parseSync, Visitor } from "vite";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const ENTRY = "web/src/main.ts";
const OLD_TREE = "web/foldkit/";

const run = (command: string, ...args: readonly string[]) => {
  const result = spawnSync(command, args, { cwd: REPO_ROOT, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")}: ${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout;
};

const contentOf = (file: string) =>
  readFileSync(path.join(REPO_ROOT, file), "utf8");

type Specifier = {
  readonly value: string;
  readonly start: number;
  readonly end: number;
};

const specifiersOf = (file: string): readonly Specifier[] => {
  const { program, errors } = parseSync(file, contentOf(file));
  if (errors.length > 0) {
    throw new Error(`${file} を読めない: ${errors[0]?.message}`);
  }
  const specifiers: Specifier[] = [];
  const collect = ({ source }: { source: ESTree.Expression | null }) => {
    if (source?.type === "Literal" && typeof source.value === "string") {
      const { value, start, end } = source;
      specifiers.push({ value, start, end });
    }
  };
  new Visitor({
    ImportDeclaration: collect,
    ExportNamedDeclaration: collect,
    ExportAllDeclaration: collect,
    ImportExpression: collect,
    TSImportType: collect,
  }).visit(program);
  return specifiers;
};

const webFiles = run(
  "git",
  "ls-files",
  "--cached",
  "--others",
  "--exclude-standard",
  "web/src/*.ts",
  "web/foldkit/*.ts",
  "web/prerender.ts",
)
  .split("\n")
  .filter((file) => file !== "" && existsSync(path.join(REPO_ROOT, file)));

const importsOf = new Map(webFiles.map((file) => [file, specifiersOf(file)]));

const targetOf = (file: string, { value }: Specifier) => {
  const target = path.join(path.dirname(file), value);
  return importsOf.has(`${target}.ts`) ? `${target}.ts` : target;
};

const isFoldkitPackage = ({ value }: Specifier) =>
  /^@?foldkit(\/|$)/.test(value);

const isRelative = ({ value }: Specifier) => value.startsWith(".");

const filesToMove = () => {
  const reachesOldTree = new Set(
    webFiles.filter((file) => file.startsWith(OLD_TREE)),
  );
  const candidates = webFiles.filter(
    (file) => !file.startsWith(OLD_TREE) && file !== ENTRY,
  );
  for (;;) {
    const found = candidates.filter(
      (file) =>
        !reachesOldTree.has(file) &&
        (importsOf.get(file) ?? []).some(
          (specifier) =>
            isFoldkitPackage(specifier) ||
            (isRelative(specifier) &&
              reachesOldTree.has(targetOf(file, specifier))),
        ),
    );
    if (found.length === 0) {
      return candidates.filter((file) => reachesOldTree.has(file));
    }
    for (const file of found) {
      reachesOldTree.add(file);
    }
  }
};

const moved = new Set(filesToMove());

const destinationOf = (file: string) =>
  moved.has(file) ? file.replace(/^web\/(src\/)?/, OLD_TREE) : file;

const rewrittenSpecifier = (file: string, specifier: Specifier) => {
  const target = targetOf(file, specifier);
  const relative = path.relative(
    path.dirname(destinationOf(file)),
    destinationOf(target),
  );
  const extensionless =
    target.endsWith(".ts") && !specifier.value.endsWith(".ts")
      ? relative.slice(0, -".ts".length)
      : relative;
  return extensionless.startsWith(".") ? extensionless : `./${extensionless}`;
};

const rewritten = (file: string) =>
  (importsOf.get(file) ?? [])
    .filter(isRelative)
    .toSorted((left, right) => right.start - left.start)
    .reduce(
      (content, specifier) =>
        `${content.slice(0, specifier.start)}${JSON.stringify(rewrittenSpecifier(file, specifier))}${content.slice(specifier.end)}`,
      contentOf(file),
    );

const removeEmptyDirectories = (directory: string) => {
  const absolute = path.join(REPO_ROOT, directory);
  if (readdirSync(absolute).length === 0) {
    rmdirSync(absolute);
    removeEmptyDirectories(path.dirname(directory));
  }
};

if (process.argv.includes("--check")) {
  if (moved.size > 0) {
    console.error(
      `Foldkit か ${OLD_TREE} を import する file が残っている:\n${[...moved].join("\n")}`,
    );
    process.exit(1);
  }
} else if (moved.size > 0) {
  const contents = new Map(
    [...moved, ENTRY].map((file) => [destinationOf(file), rewritten(file)]),
  );
  for (const [destination, content] of contents) {
    const absolute = path.join(REPO_ROOT, destination);
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  for (const file of moved) {
    rmSync(path.join(REPO_ROOT, file));
    removeEmptyDirectories(path.dirname(file));
  }
  run("node_modules/.bin/biome", "check", "--write", OLD_TREE, ENTRY);
}
