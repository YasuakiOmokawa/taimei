import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const VITEST_LIST_TIMEOUT = 120_000;
const FILE_WITH_EACH = "web/src/app/__tests__/application-for-path.test.ts";

type Counterpart = {
  readonly newFile: `web/src/${string}`;
  readonly reasonByOmittedName: Readonly<Record<string, string>>;
};

const READS_PACKAGE_JSON =
  "画面の実装に依らず package.json を見る。旧い file が消えるまでは旧い file が確かめる (移すのは #790)";

const CLICK_HANDLED_BY_BROWSER_ROUTER =
  "anchor の click を受けるのは effect/ui の BrowserRouter で、browser が要る。e2e が /privacy への移動 (public.spec.ts) と /auth への移動 (auth.spec.ts) を見て、部品の試験が横取りしない印を見る。公開ページに /dashboard と外の site への link は無い";

const YEAR_IS_REQUIRED_PROP =
  "年は必須の props で、起動の前に読む。年の無い状態と、年を読む Command は無い";

const NO_API_CLIENT_LAYER =
  "公開ページの entry は SpaHttpClient の Layer を渡さないので、API の client を使う Command を足すと型エラーになる。契約だけの import は通信せず、JS の大きさにしか響かない";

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
  "web/foldkit/privacy/__tests__/Privacy.scene.test.ts": {
    newFile: "web/src/privacy/__tests__/Privacy.scene.test.ts",
    reasonByOmittedName: {},
  },
  "web/foldkit/app/__tests__/public-application.story.test.ts": {
    newFile: "web/src/app/__tests__/public-application.story.test.ts",
    reasonByOmittedName: {
      "application public の link > 自分の route への link は、document を読み直さずに URL を替える":
        CLICK_HANDLED_BY_BROWSER_ROUTER,
      "application public の link > 同じ origin でも自分の route でない /auth への link は、document を読み直す":
        CLICK_HANDLED_BY_BROWSER_ROUTER,
      "application public の link > 同じ origin でも自分の route でない /dashboard/teams への link は、document を読み直す":
        CLICK_HANDLED_BY_BROWSER_ROUTER,
      "application public の link > 外の site への link は、document を読み直す":
        CLICK_HANDLED_BY_BROWSER_ROUTER,
    },
  },
  "web/foldkit/app/__tests__/dashboard-route.test.ts": {
    newFile: "web/src/app/__tests__/dashboard-route.test.ts",
    reasonByOmittedName: {},
  },
  "web/foldkit/landing/__tests__/Landing.scene.test.ts": {
    newFile: "web/src/landing/__tests__/Landing.scene.test.ts",
    reasonByOmittedName: {
      "LP の link と footer > 年を読み終えるまでは、年の無い著作権の表示を描く":
        YEAR_IS_REQUIRED_PROP,
    },
  },
  "web/foldkit/landing/__tests__/Landing.story.test.ts": {
    newFile: "web/src/landing/__tests__/Landing.scene.test.ts",
    reasonByOmittedName: {
      "メニューを閉じた状態で始まり、今年を読む Command を出す":
        YEAR_IS_REQUIRED_PROP,
      "読んだ年を Model に入れる": YEAR_IS_REQUIRED_PROP,
    },
  },
  "web/foldkit/dashboard/__tests__/mutation.story.test.ts": {
    newFile: "web/src/dashboard/__tests__/mutation.story.test.ts",
    reasonByOmittedName: {},
  },
  "web/foldkit/dashboard/__tests__/mutation.types.test.ts": {
    newFile: "web/src/dashboard/__tests__/mutation.types.test.ts",
    reasonByOmittedName: {},
  },
  "web/foldkit/__tests__/acceptance/682-dashboard-ui-parts.test.ts": {
    newFile: "web/src/__tests__/acceptance/682-dashboard-ui-parts.test.ts",
    reasonByOmittedName: {
      "#682 form の要素を直に書く場所 > AC-015 page と application の code、shared の直下の code に、form の要素を直に書いた行が無い":
        "lint が止める (taimei/no-raw-form-element)",
      "#682 dashboard が使う UI 部品: button > AC-010 button の部品は、送信中の button と止められた button に aria-disabled を付け、click の handler を持たせない":
        "effect/ui の Button は、無効な button に既定の動作を止める handler を付ける。押しても Message が届かないことを、新しい file の AC-010 が見る",
    },
  },
  "web/foldkit/__tests__/acceptance/679-landing-page.test.ts": {
    newFile: "web/src/__tests__/acceptance/679-landing-page.test.ts",
    reasonByOmittedName: {
      "#679 LP の page と application public の / > AC-009 application public と公開ページの page の code に、契約と API の client が無い":
        NO_API_CLIENT_LAYER,
      "#679 LP の page と application public の / > AC-011 web/src/landing の下に、Foldkit の Story で書いた試験と Scene で書いた試験がある":
        "Foldkit の試験の書き方だけを見る",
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
        "#678 プライバシーポリシーの page と application public > AC-014 application public と page の code に、契約と API の client が無い":
          NO_API_CLIENT_LAYER,
        "#678 プライバシーポリシーの page と application public > AC-015 web/src/privacy の下に、今の文面の試験の 7 つの試験名を持つ Scene の試験がある":
          "この表が、7 つの試験の名前を見る",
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
