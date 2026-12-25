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

const DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER =
  "anchor の click を受けるのは effect/ui の BrowserRouter で、browser が要る。dashboard-frame.spec.ts が、画面の中の移動、/privacy への document の読み直し、新しいタブを見る";

const MOVED_WITH_TEAMS_PAGE = "チームの一覧の画面と一緒に移す (#784)";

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
  "web/foldkit/app/__tests__/dashboard-application.story.test.ts": {
    newFile: "web/src/app/__tests__/dashboard-application.story.test.ts",
    reasonByOmittedName: {
      "更新が変えたものを cache に反映する > 自分のレベルの変更に、契約に無い level を渡すと型エラーになり (bun run typecheck で見る)、実行しても作れない":
        "effect/ui の constructor は値を検査しない。作れないことは型が見て、API の応答は契約の decode が見る",
      "document を離れる > dashboard の route への link は、document を読み直さずに URL を替える":
        DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER,
      "document を離れる > dashboard の route でない link は、その行き先へ document を読み直す (0)":
        DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER,
      "document を離れる > dashboard の route でない link は、その行き先へ document を読み直す (1)":
        "/dashboard の下の知らない path への link は、読み直さずに画面の中で Not Found を出す形に変わった。今の画面にその link は無い",
      "document を離れる > dashboard の route でない link は、その行き先へ document を読み直す (2)":
        DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER,
    },
  },
  "web/foldkit/__tests__/acceptance/669-dashboard-switch.test.ts": {
    newFile: "web/src/__tests__/acceptance/669-dashboard-switch.test.ts",
    reasonByOmittedName: {
      "dashboard の画面 > AC-006 前に見た一覧へ戻ると、取り直しの応答を待つ間は前の一覧を描き、応答の後は新しい一覧を描く":
        MOVED_WITH_TEAMS_PAGE,
      "dashboard の画面 > AC-010 /dashboard/teams の画面の title は Taimei である":
        MOVED_WITH_TEAMS_PAGE,
      "SPA の build の成果物 > AC-011 React と React 用の package の module を入れない":
        "lint が止める (no-restricted-imports の react)",
      "SPA の build の成果物 > AC-012 web の外の module は契約と、契約が使う値の file だけで、server だけが使う package の module と秘密の名前を入れない":
        "spa-bundle.test.ts が同じことを見る",
    },
  },
  "web/foldkit/__tests__/acceptance/681-dashboard-application-cache.test.ts": {
    newFile:
      "web/src/__tests__/acceptance/681-dashboard-application-cache.test.ts",
    reasonByOmittedName: {
      "application dashboard が document を離れる時 > AC-011 401 の応答を受けた取得は、その結果を application の update に渡すまで document を離れない":
        "取得の Command は document を離れる関数を持たず、結果 (RequiredSignIn) だけを返す。離れる Command を出すのは application の update だけ",
      "application dashboard が、更新が変えたものを cache に反映する時 > AC-017 web/src/app・web/src/dashboard・web/src/shared に、browser の storage と effect/persistence を書かない":
        "lint が止める (no-restricted-globals・no-restricted-properties・no-restricted-imports)",
      "application dashboard の URL と link > AC-019 dashboard の route への link を押すと document を読み直さずに URL を替え、dashboard の外の path への link を押すと document を読み直す":
        DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER,
      "application public の link > AC-020 / の画面でプライバシーポリシーの link を押すと、document を読み直さずに /privacy へ移り、title がプライバシーポリシーになる":
        "公開ページの試験で、public.spec.ts が見る",
      "application public の link > AC-021 / の画面でログインの link を押すと、document を読み直して /auth へ移る":
        "公開ページの試験で、auth.spec.ts が見る",
      "application の定義の置き方 > AC-022 web/src/app/public と web/src/app/dashboard に、URL を積む・置き換える Foldkit の関数の呼び出しを書かない":
        "Foldkit の関数だけを見る。新しい tree は Foldkit を import できない",
      "application の定義の置き方 > AC-023 web/src/app/__tests__/ の下に、application dashboard の定義を import する Story テストが在る":
        "この表が、試験の名前を見る",
    },
  },
  "web/foldkit/__tests__/acceptance/683-dashboard-frame-teams-page.test.ts": {
    newFile:
      "web/src/__tests__/acceptance/683-dashboard-frame-teams-page.test.ts",
    reasonByOmittedName: {
      "dashboard の枠 > AC-006 footer のプライバシーポリシーの link を押すと、document を読み直して /privacy へ移り、画面の中では URL を替えない":
        DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER,
      "チームの一覧 > AC-009 一覧の応答を待つ間、見出しのチームと、読み込み中であることを伝える status を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの一覧 > AC-010 一覧の応答が届くと、説明の文と、チームごとの名前の link を応答の順に描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの一覧 > AC-011 一覧が空で、自分が管理者なら、チームを作る案内を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの一覧 > AC-012 一覧が空で、自分が管理者でなければ、割り当てを頼む案内を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの一覧 > AC-013 一覧の取得が失敗すると、見出しのチームと「チームを取得できませんでした」を描き、作成の form を描かない":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-014 自分が管理者なら、チーム名の必須の input と、submit の button「チームを作る」を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-015 自分が管理者でなければ、チーム名の input も「チームを作る」の button も描かない":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-016 名前を入れて送信すると、その名前の作成を 1 回送り、成功すると、応答の id のチームの画面へ document を読み直さずに移る":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-017 作成が成功した後に一覧へ入ると、取り直しの応答が届くまで前の一覧を描かず、届くと新しい一覧を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-018 作成の応答を待つ間、「チームを作る」の button は無効である":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-019 作成の応答を待つ間にもう一度送信しても、作成の要求は 1 回のままである":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-020 同じ名前のチームが在って作成が失敗すると、alert に「同じ名前がすでにあります」を描き、画面は移らない":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-021 作成が契約の外の失敗で終わると、alert に「チームを作れませんでした」を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-022 作成が失敗した後に一覧へ入り直すと、取り直しの応答を待たずに前の一覧を描く":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-023 失敗の後にもう一度送信して成功すると、alert が消える":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-024 作成の応答が 401 だと、今の path を callbackUrl にした /auth へ document ごと移る":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-025 作成の応答の session の印が最初の応答と違うと、document を読み直し、新しいチームの画面へは移らない":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-028 名前を入れて作成に失敗した後、一覧を離れて戻ると、名前の input は空で、alert は無い":
        MOVED_WITH_TEAMS_PAGE,
      "チームの作成 > AC-029 作成の応答を待つ間に一覧を離れ、その後に成功が届いても、新しいチームの画面へ移り、次に一覧へ入ると取り直しの応答が届くまで前の一覧を描かない":
        MOVED_WITH_TEAMS_PAGE,
      "link の hover での先読み > AC-026 一覧のチームの link に hover すると、そのチームを 1 回取得し、続けてそのチームの route へ入っても取得は 1 回のままである":
        MOVED_WITH_TEAMS_PAGE,
      "試験と lint > AC-030 web/src/dashboard の下に、Foldkit の Story で書いた試験と Scene で書いた試験が在る":
        "Foldkit の試験の書き方だけを見る",
      "試験と lint > AC-031 page と application の file に書いた、更新の endpoint を読む行を、lint が指摘する":
        "oxlint-plugin.test.ts が web/src の probe で見る",
      "試験と lint > AC-032 page の file に書いた h.keyed の form の要素の行を lint が指摘し、h.keyed の li の行と、web/src/shared/ui/ の下の同じ行は指摘しない":
        "oxlint-rule-scopes.test.ts が web/src の probe で見る",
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
