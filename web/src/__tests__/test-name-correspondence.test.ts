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

const READS_PACKAGE_JSON =
  "画面の実装に依らず package.json を見る。旧い file が消えるまでは旧い file が確かめる (移すのは #790)";

const WRITTEN_WITH_PRIVACY_PAGE =
  "プライバシーポリシーの page と application public の試験。#775 で書く";

const COUNTERPART_BY_OLD_FILE: Readonly<
  Record<`web/foldkit/${string}`, Counterpart>
> = {
  "web/foldkit/shared/ui/__tests__/button-view.types.test.ts": {
    newFile: "web/src/shared/ui/__tests__/button-view.types.test.ts",
    reasonByOmittedName: {},
  },
  "web/foldkit/shared/ui/__tests__/icon-view.test.ts": {
    newFile:
      "web/src/__tests__/acceptance/677-678-public-ui-parts-privacy-page.test.ts",
    reasonByOmittedName: {
      "固定した版の lucide のどの icon も、子の図形を 1 つも落とさずに描く (lucide を上げて落ちたら、icon-view.ts の tag の表に足す)":
        "新しい icon の部品は tag の表を持たず、lucide の図形をそのまま描くので、図形を落とせない",
    },
  },
  "web/foldkit/__tests__/acceptance/677-678-public-ui-parts-privacy-page.test.ts":
    {
      newFile:
        "web/src/__tests__/acceptance/677-678-public-ui-parts-privacy-page.test.ts",
      reasonByOmittedName: {
        "#677 公開ページが使う UI 部品 > AC-006 部品・page・application public の code に、lucide-react と手書きの <svg が無い":
          "lint が止める (no-restricted-imports の lucide-react と taimei/no-raw-svg-element)",
        "#677 公開ページが使う UI 部品 > AC-007 lucide は 0.482.0 に固定され、@foldkit/ui を宣言する時は 0.170.0 に固定されている":
          READS_PACKAGE_JSON,
        "#677 公開ページが使う UI 部品 > AC-008 package.json に workspaces が無い":
          READS_PACKAGE_JSON,
        "#678 プライバシーポリシーの page と application public > AC-010 application public で /privacy を開くと、今のプライバシーポリシーと同じ文面が出る":
          WRITTEN_WITH_PRIVACY_PAGE,
        "#678 プライバシーポリシーの page と application public > AC-011 application public で /privacy を開くと、title がプライバシーポリシーになる":
          WRITTEN_WITH_PRIVACY_PAGE,
        "#678 プライバシーポリシーの page と application public > AC-012 application public をほかの path で開いた後、URL が /privacy に変わると title がプライバシーポリシーになる":
          WRITTEN_WITH_PRIVACY_PAGE,
        "#678 プライバシーポリシーの page と application public > AC-013 application public を /privacy でない path で開くと、プライバシーポリシーの見出しは出ず、title は Taimei":
          WRITTEN_WITH_PRIVACY_PAGE,
        "#678 プライバシーポリシーの page と application public > AC-014 application public と page の code に、契約と API の client が無い":
          WRITTEN_WITH_PRIVACY_PAGE,
        "#678 プライバシーポリシーの page と application public > AC-015 web/src/privacy の下に、今の文面の試験の 7 つの試験名を持つ Scene の試験がある":
          WRITTEN_WITH_PRIVACY_PAGE,
      },
    },
};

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
