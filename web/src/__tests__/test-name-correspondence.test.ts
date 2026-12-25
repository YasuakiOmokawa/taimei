import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const VITEST_LIST_TIMEOUT = 120_000;
const FILE_WITH_EACH = "web/src/app/__tests__/runtime-for-path.test.ts";

type Counterpart = {
  readonly newFile: `web/src/${string}`;
  readonly reasonByOmittedName: Readonly<Record<string, string>>;
};

const COUNTERPART_BY_OLD_FILE: Readonly<
  Record<`web/foldkit/${string}`, Counterpart>
> = {};

const mismatches = (
  oldNames: readonly string[],
  newNames: readonly string[],
  omittedNames: readonly string[],
) => ({
  missing: oldNames.filter(
    (name) => !newNames.includes(name) && !omittedNames.includes(name),
  ),
  needlesslyOmitted: omittedNames.filter(
    (name) => !oldNames.includes(name) || newNames.includes(name),
  ),
});

type ListedTest = { readonly name: string; readonly file: string };

const listTests = (): readonly ListedTest[] => {
  const result = spawnSync(
    path.join(REPO_ROOT, "node_modules/.bin/vitest"),
    [
      "list",
      FILE_WITH_EACH,
      ...Object.entries(COUNTERPART_BY_OLD_FILE).flatMap(
        ([oldFile, { newFile }]) => [oldFile, newFile],
      ),
      "--project",
      "web",
      "--no-static-parse",
      "--json",
    ],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(`vitest list が失敗した: ${result.stderr}`);
  }
  return JSON.parse(result.stdout.slice(result.stdout.indexOf("[\n")));
};

let listed: readonly ListedTest[] | undefined;

const namesOf = (file: string) => {
  listed ??= listTests();
  return listed
    .filter((test) => path.relative(REPO_ROOT, test.file) === file)
    .map(({ name }) => name);
};

describe("旧い画面の試験と、新しい画面の試験の、名前の対応", () => {
  it("新しい file に無い名前と、要らなくなった除外を挙げる", () => {
    expect(
      mismatches(
        ["対応する", "理由があって除く", "書き忘れた"],
        ["対応する", "新しく足した"],
        ["理由があって除く", "対応する", "旧い file に無い"],
      ),
    ).toEqual({
      missing: ["書き忘れた"],
      needlesslyOmitted: ["対応する", "旧い file に無い"],
    });
  });

  it(
    "vitest が挙げる名前は、it.each を展開した後の名前である",
    () => {
      const names = namesOf(FILE_WITH_EACH);

      expect(names).not.toEqual([]);
      expect(names.filter((name) => name.includes("%s"))).toEqual([]);
    },
    VITEST_LIST_TIMEOUT,
  );

  it(
    "表に載せた旧い file の試験の名前は、除いたもののほかは、対応する新しい file に全て在る",
    () => {
      expect(
        Object.entries(COUNTERPART_BY_OLD_FILE)
          .map(([oldFile, { newFile, reasonByOmittedName }]) => {
            const oldNames = namesOf(oldFile);
            return {
              oldFile,
              hasNoTests: oldNames.length === 0,
              ...mismatches(
                oldNames,
                namesOf(newFile),
                Object.keys(reasonByOmittedName),
              ),
            };
          })
          .filter(
            ({ hasNoTests, missing, needlesslyOmitted }) =>
              hasNoTests || missing.length > 0 || needlesslyOmitted.length > 0,
          ),
      ).toEqual([]);
    },
    VITEST_LIST_TIMEOUT,
  );
});
