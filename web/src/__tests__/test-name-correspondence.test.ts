import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const VITEST_LIST_TIMEOUT = 120_000;
const FILE_WITH_EACH = "web/src/app/__tests__/application-for-path.test.ts";

type NewFile = `web/src/${string}`;

type Counterpart = {
  readonly newFile: NewFile | readonly NewFile[];
  readonly reasonByOmittedName: Readonly<Record<string, string>>;
};

const FOLDKIT_ONLY = "Foldkit の版か API だけを見る";

const REPOS_CHECKOUT =
  "repos/ を本番の build に入れないことは infra/__tests__/deploy-workflow.test.ts が見る。repos/ は #791 で消える";

const CLICK_HANDLED_BY_BROWSER_ROUTER =
  "anchor の click を受けるのは effect/ui の BrowserRouter で、browser が要る。e2e が /privacy への移動 (public.spec.ts) と /auth への移動 (auth.spec.ts) を見て、部品の試験が横取りしない印を見る。公開ページに /dashboard と外の site への link は無い";

const DASHBOARD_LINK_HANDLED_BY_BROWSER_ROUTER =
  "anchor の click を受けるのは effect/ui の BrowserRouter で、browser が要る。dashboard-frame.spec.ts が、画面の中の移動、/privacy への document の読み直し、新しいタブを見る";

const MUTATION_STATE_IS_IN_APPLICATION =
  "更新の状態は application が持つ。状態の遷移は mutation.story.test.ts、画面に出る結果は 683-dashboard-frame-teams-page.test.ts が見る。作成が成功すると作ったチームの画面へ移って page が作り直されるので、page は成功で名前を空にする処理を持たない";

const shownByMembersAcceptance = (criteria: string) =>
  `page は状態を持たない view の関数なので、application を開いて見る 686-members-page.test.ts の ${criteria} が見る`;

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
  "web/foldkit/dashboard/__tests__/Teams.scene.test.ts": {
    newFile: "web/src/dashboard/__tests__/Teams.scene.test.ts",
    reasonByOmittedName: {
      "チームの作成の form > 名前を入れて送信すると、応答を待つ間は button が無効になり、成功すると名前が空に戻る":
        MUTATION_STATE_IS_IN_APPLICATION,
    },
  },
  "web/foldkit/dashboard/__tests__/Teams.story.test.ts": {
    newFile: "web/src/dashboard/__tests__/Teams.scene.test.ts",
    reasonByOmittedName: {
      "チームの一覧の page の名前の form > 空の名前と、未送信の状態で始まる":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 送信すると送信中になり、入力した名前の作成を出す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 送信中にもう一度送信しても、作成は 1 回だけ走る":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 成功すると、名前を空にして未送信に戻り、変えたものと新しいチームの id を application に渡す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 失敗すると、契約の失敗の文言を表示に渡し、名前を残し、application には何も渡さない (一覧に印を付けない)":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 失敗の後の成功は、失敗の表示を消してから、成功を application に渡す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 作成が 401 を受けると、送信中のまま application に渡す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 作成が session の変化 を受けると、送信中のまま application に渡す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 作り直した後に届いた成功も、application に渡す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの一覧の page の名前の form > 送信中でなければ作り直し、送信中なら名前と状態を残す":
        MUTATION_STATE_IS_IN_APPLICATION,
      "チームの link の hover を、そのチームの id で application に渡す":
        "同じ file の「link に hover すると、そのチームの id を application に渡す」が見る",
    },
  },
  "web/foldkit/__tests__/acceptance/684-team-page.test.ts": {
    newFile: "web/src/__tests__/acceptance/684-team-page.test.ts",
    reasonByOmittedName: {
      "試験 > AC-028 web/src/dashboard の下に、星取表を描く Scene の試験と、保存を扱う Story の試験が在る":
        "Foldkit の試験の書き方だけを見る",
    },
  },
  "web/foldkit/dashboard/__tests__/my-levels-form.story.test.ts": {
    newFile: "web/src/dashboard/__tests__/my-levels-form.story.test.ts",
    reasonByOmittedName: {
      "自分のレベルの保存 > 送信中にもう一度送信しても、保存は 1 回だけ走り、保存中の値も替えない":
        "送信中の 2 回目を捨てるのは application。画面に出る結果は 684-team-page.test.ts の AC-017・022 と「保存の応答を待つ間に選び直して送信しても、自分の行は先に送った値のままである」が見る",
      "自分のレベルの保存 > 成功すると未送信に戻り、下書きを残し、変えた自分のレベルを application に渡す":
        "成功を受け取るのは application で、page は渡さない。画面に出る結果は 684-team-page.test.ts の AC-013・021 と、同じ file の「保存が成功した後に自分のレベルが別の値へ変わっても、選んだ値を出したままにする」が見る",
      "自分のレベルの保存 > 保存が 401 を受けると、送信中のまま application に渡す":
        "保存の結果を受け取るのは application。遷移は mutation.story.test.ts、ログインの画面へ移り button が無効のままであることは 684-team-page.test.ts の AC-025 が見る",
      "自分のレベルの保存 > 保存が session の変化 を受けると、送信中のまま application に渡す":
        "保存の結果を受け取るのは application。document を読み直し button が無効のままであることは 684-team-page.test.ts の AC-026 が見る",
    },
  },
  "web/foldkit/__tests__/acceptance/685-team-management.test.ts": {
    newFile: "web/src/__tests__/acceptance/685-team-management.test.ts",
    reasonByOmittedName: {
      "チームの一覧の page と試験 > AC-037 web/src/dashboard の下に、スキルを足す form を描く Scene の試験と、チームの管理を扱う Story の試験が在る":
        "Foldkit の試験の書き方 (foldkit/scene と foldkit/story の file が在ること) だけを見る",
      "チームの一覧の page と試験 > AC-038 web/src/dashboard/pages に Command.mapMessage を書かない":
        "Foldkit の書き方 (子の Command の包み直し) だけを見る。新しいページは Command を持たず event を emit し、Team-management.scene.test.ts が emitted を確かめる",
    },
  },
  "web/foldkit/__tests__/acceptance/722-review-12.test.ts": {
    newFile: "web/src/__tests__/acceptance/722-review-12.test.ts",
    reasonByOmittedName: {
      "#722 12-3 stage の表の、一緒に動く値 > custom domain で出す stage の値に本番以外の入口 (testing/staging-worker.ts) を書くと、bun run typecheck が落ちる":
        "infra/__tests__/stages.test.ts の「stage の表は、入口と配信のされ方を一緒に動く形でだけ書ける」が @ts-expect-error で見る",
      "#722 12-3 stage の表の、一緒に動く値 > Access の後ろで出す stage の値に本番の入口 (src/worker.ts) を書くと、bun run typecheck が落ちる":
        "infra/__tests__/stages.test.ts の「stage の表は、入口と配信のされ方を一緒に動く形でだけ書ける」が @ts-expect-error で見る",
      "#722 12-4 送信中だけ意味のある値 > 自分のレベルの保存が成功した後、チームの page の Model は送った値を持たない":
        "型が止める。送った値を持てるのは Mutation.Model の Submitting だけで、Idle と Rejected に欄が無い。遷移は mutation.story.test.ts、画面に出る値は同じ describe の「保存の応答を待つ間は…」が確かめる",
      "#722 12-4 送信中だけ意味のある値 > 自分のレベルの保存が失敗した後、チームの page の Model は送った値を持たない":
        "型が止める。送った値を持てるのは Mutation.Model の Submitting だけで、Idle と Rejected に欄が無い。遷移は mutation.story.test.ts、画面に出る値は同じ describe の「保存の応答を待つ間は…」が確かめる",
      "#722 12-4 確認の付いた更新の取り消し > 失敗の文言が出ているスキルの削除を押すと、出る Command の引数は失敗の文言を持たない":
        "型が止める。Command の引数は Mutation.Sent だけで、失敗の文言の欄が無い",
      "#722 12-6 星取表の升の未記入 > 星取表の升を受け取り、未記入かを見ずにレベルを読む code を書くと、bun run typecheck が落ちる":
        "skill-matrix.test.ts の「未記入かを見ずに、升のレベルと学びたいを読めない」が @ts-expect-error で見る",
      "#722 12-6 星取表の升の未記入 > 星取表の升を受け取り、未記入かを見ずに学びたいを読む code を書くと、bun run typecheck が落ちる":
        "skill-matrix.test.ts の「未記入かを見ずに、升のレベルと学びたいを読めない」が @ts-expect-error で見る",
      "#722 12-6 GLOSSARY の未記入 > GLOSSARY.md が「未記入」の項を持ち、その項が「未経験」に触れる":
        "src/__tests__/acceptance/722-review-12.test.ts へ移した",
      "#722 12-7 事業所の scope が付いた接続 > Db の Service に scope の外の接続 (db/drizzle/client.ts の db) を渡すと、bun run typecheck が落ちる":
        "src/services/__tests__/db-service.test.ts が @ts-expect-error で見る",
      "#722 12-7 事業所の scope が付いた接続 > チームを読む関数 (findTeam) に scope の外の接続を渡すと、bun run typecheck が落ちる":
        "src/services/__tests__/db-service.test.ts が @ts-expect-error で見る",
      "#722 12-7 事業所の scope が付いた接続 > ReadDb の Service と purgeDeparted と writeInCompanyScope に scope の外の接続 (db) を渡す code は、bun run typecheck を通る":
        "src/services/__tests__/db-service.test.ts が @ts-expect-error で見る",
      "#722 12-8 deploy の順序 > staging の job で migrate の step を印の確認の step より前に置くと、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > staging の job で deploy の step を migrate の step より前に置くと、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > staging の job で smoke の step を deploy の step より前に置くと、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > 本番の job の needs: staging を消すと、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > 本番の job で deploy の step を migrate の step より前に置くと、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > staging の job の deploy の --stage を production にすると、infra の試験が落ちる":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-8 deploy の順序 > 今の deploy.yml では、infra の試験が通る":
        "infra/__tests__/deploy-workflow.test.ts が、同じ順序を今の deploy.yml に直に見る",
      "#722 12-9 qa-serve の起動と停止 > serve の migrate が落ちると、それまでに起こした PG の container と auth の compose を止め、0 以外で終わる":
        "scripts/__tests__/qa-serve.test.ts へ移した",
      "#722 12-9 qa-serve の起動と停止 > down は、serve が起こしていない port 3000 の listener の process を止めない":
        "scripts/__tests__/qa-serve.test.ts へ移した",
      "#722 12-11 e2e の compose の command > E2E_SERVICE_COMMAND を渡さずに解いた docker-compose.e2e.yml の e2e の service の command は、流すと 0 以外で終わる":
        "scripts/__tests__/e2e-service-command.test.ts へ移した",
      "#722 12-11 e2e の compose の command > E2E_SERVICE_COMMAND を渡して解いた docker-compose.e2e.yml の e2e の service の command は、流すとその値を流す":
        "scripts/__tests__/e2e-service-command.test.ts へ移した",
    },
  },
  "web/foldkit/dashboard/__tests__/Team.scene.test.ts": {
    newFile: [
      "web/src/dashboard/__tests__/Team.scene.test.ts",
      "web/src/dashboard/__tests__/Team-management.scene.test.ts",
      "web/src/__tests__/acceptance/685-team-management.test.ts",
    ],
    reasonByOmittedName: {
      "自分のレベルの form > 記入して保存すると、応答を待つ間は自分の行に送った値を描いて button を無効にし、成功すると application に渡す":
        "更新の状態は application が持ち、成功を受け取るのも application で、page は渡さない。状態の遷移は mutation.story.test.ts、画面に出る結果は 684-team-page.test.ts の AC-011・012・013 が見る",
    },
  },
  "web/foldkit/dashboard/__tests__/Team.story.test.ts": {
    newFile: [
      "web/src/dashboard/__tests__/Team.scene.test.ts",
      "web/src/dashboard/__tests__/Team-management.scene.test.ts",
      "web/src/__tests__/acceptance/685-team-management.test.ts",
    ],
    reasonByOmittedName: {
      "チームの page と自分のレベルの記入 > 下書きの無い、未送信の状態で始まる":
        "page の Model の形で、更新の状態は application が持つ。始めに画面へ出る値は Team.scene.test.ts の「記入済みのスキルは保存したレベルを選び、未記入のスキルは「—: 未記入」を選ぶ」と my-levels-form.story.test.ts の「下書きの無い、未送信の状態で始まる」が見る",
      "チームの page と自分のレベルの記入 > 記入の送信を記入の module に渡し、保存の間は送信中で、成功すると変えた自分のレベルを application に渡す":
        "記入の module への配線は無くなり、更新の状態は application が持つ。page が送信を出すことは my-levels-form.story.test.ts、画面に出る結果は 684-team-page.test.ts の AC-011・012・013 が見る",
    },
  },
  "web/foldkit/__tests__/acceptance/686-members-page.test.ts": {
    newFile: "web/src/__tests__/acceptance/686-members-page.test.ts",
    reasonByOmittedName: {
      "試験 > AC-011 web/src/dashboard の下に招待の link を描く Scene の試験が在り、web/src の下の Story の試験が /dashboard/members を扱う":
        "この表が、試験の名前を見る",
    },
  },
  "web/foldkit/dashboard/__tests__/Members.scene.test.ts": {
    newFile: "web/src/__tests__/acceptance/686-members-page.test.ts",
    reasonByOmittedName: {
      "メンバーの page > 見出し・説明と、taimei-auth のメンバーの画面を新しいタブで開く招待の link を描く":
        shownByMembersAcceptance("AC-001 と AC-007"),
      "メンバーの page > メンバーごとに、名前・メールアドレス・役割の行を渡された順に描く":
        shownByMembersAcceptance("AC-002"),
      "メンバーの page > 役割は taimei-auth の画面と同じ表示名で描く":
        shownByMembersAcceptance("AC-003"),
      "メンバーの page > 一覧が空なら、列の見出しだけの表を描き、案内の文言を足さない":
        shownByMembersAcceptance("AC-005"),
      "メンバーの page > 読み込み中は、見出しと招待の link と、読み込み中の status を描き、表を描かない":
        shownByMembersAcceptance("AC-001"),
      "メンバーの page > 取得の失敗は、見出しと招待の link と失敗の文言を描き、表を描かない":
        shownByMembersAcceptance("AC-006"),
      "メンバーの page > 裏で取り直している間は、前の一覧を描き、読み込み中の status を描かない":
        shownByMembersAcceptance("AC-009"),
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
          "lucide の版は同じ file の「#677 package.json」が見る。@foldkit/ui は #792 で消える",
        "#677 公開ページが使う UI 部品 > AC-008 package.json に workspaces が無い":
          "同じ file の「#677 package.json」へ移した",
        "#678 プライバシーポリシーの page と application public > AC-014 application public と page の code に、契約と API の client が無い":
          NO_API_CLIENT_LAYER,
        "#678 プライバシーポリシーの page と application public > AC-015 web/src/privacy の下に、今の文面の試験の 7 つの試験名を持つ Scene の試験がある":
          "この表が、7 つの試験の名前を見る",
      },
    },
  "web/foldkit/__tests__/acceptance/668-680-public-switch-spa-http-client.test.ts":
    {
      newFile:
        "web/src/__tests__/acceptance/668-680-public-switch-spa-http-client.test.ts",
      reasonByOmittedName: {
        "#668 公開ページを Foldkit に切り替える > AC-013 利用者に届く web の code に、描画済みの DOM を引き継いで起動する呼び出しが無い":
          "「#668 公開ページの切り替え」の同じ番号の試験へ移した",
        "#668 公開ページを Foldkit に切り替える > AC-015 SPA の入口と application の起動の file は window・document に触れても lint が指摘せず、page の file に書いた同じ行は指摘する":
          "「#668 公開ページの切り替え」の同じ番号の試験へ移した",
        "#680 失敗の文言と送信の状態 > AC-031 送信の状態は Idle・Submitting・Rejected の 3 つで、Rejected は文言を持つ":
          "web/src/shared/__tests__/submission.test.ts が見る",
        "#680 lint > AC-033 Foldkit を import しない web の file に書いた API の client の import と、web/src/shared/failure-message.ts の外の Cause.findErrorOption の行は lint が指摘し、Foldkit の file の import と failure-message.ts の中の行は指摘しない":
          "失敗の取り出しは AC-033 に残した。API の client の import は oxlint-rule-scopes.test.ts の spa-http-client-only-in-command-files が見る",
      },
    },
  "web/foldkit/__tests__/acceptance/671-687-web-boundaries-adr-0012.test.ts": {
    newFile:
      "web/src/__tests__/acceptance/671-687-web-boundaries-adr-0012.test.ts",
    reasonByOmittedName: {
      "#687 web/index.html の先読みと application dashboard の要求 > AC-015 /dashboard を開くと、先読みした fetch はすべて使われ、先読みの外の GET は 0 件である":
        "web/src/__tests__/early-fetch-script.test.ts へ移した",
      "#687 web/index.html の先読みと application dashboard の要求 > AC-015 /dashboard/teams を開くと、先読みした fetch はすべて使われ、先読みの外の GET は 0 件である":
        "web/src/__tests__/early-fetch-script.test.ts へ移した",
      "#687 web/index.html の先読みと application dashboard の要求 > AC-015 /dashboard/teams/00000000-0000-4000-8000-0000000000aa を開くと、先読みした fetch はすべて使われ、先読みの外の GET は 0 件である":
        "web/src/__tests__/early-fetch-script.test.ts へ移した",
      "#687 web/index.html の先読みと application dashboard の要求 > AC-015 /dashboard/members を開くと、先読みした fetch はすべて使われ、先読みの外の GET は 0 件である":
        "web/src/__tests__/early-fetch-script.test.ts へ移した",
    },
  },
  "web/foldkit/__tests__/acceptance/674-675-repos-checkout-foldkit-startup.test.ts":
    {
      newFile: "web/src/shared/__tests__/crash-view.play.test.ts",
      reasonByOmittedName: {
        "#674 bundle を build する job は repos/ を checkout しない > AC-001 deploy・drift・lint の job の checkout は、repos/ を持つ repo から repos/ だけを除いた tree を出す":
          REPOS_CHECKOUT,
        "#674 bundle を build する job は repos/ を checkout しない > AC-002 workflow の checkout を repos/ を除かない設定に戻すと IaC の境界の試験が落ち、戻さなければ通る":
          REPOS_CHECKOUT,
        "#674 bundle を build する job は repos/ を checkout しない > AC-003 lint の job は pull request で走り、本番の bundle を build する":
          "infra/__tests__/deploy-workflow.test.ts へ移した",
        "#674 bundle を build する job は repos/ を checkout しない > AC-004 e2e の image の build context は repos/ を除く":
          REPOS_CHECKOUT,
        "#674 bundle を build する job は repos/ を checkout しない > AC-005 unit test の job の checkout は、repos/ を含む全体を出す":
          REPOS_CHECKOUT,
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-007 foldkit は 0.170.0、@foldkit/vite-plugin は 0.29.0 に固定されている":
          FOLDKIT_ONLY,
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-008 SPA の build の設定に Foldkit の vite plugin が入っている":
          FOLDKIT_ONLY,
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-009 resources を渡さずに application を起動する code は型エラーになり、渡す code はならない":
          FOLDKIT_ONLY,
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-010 起動の口に devTools を渡す code は型エラーになる":
          FOLDKIT_ONLY,
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-011 回復できない失敗の画面は「画面を表示できませんでした。再読み込みしてください」を出す":
          "web/src/shared/__tests__/crash-view.play.test.ts が見る",
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-012 回復できない失敗の画面の title は Taimei":
          "effect/ui の fallback は node だけを返し、title を替えない (#775 で受け入れた違い)",
        "#675 Foldkit の依存と起動の土台、回復できない失敗の画面 > AC-014 起動の口の外の Runtime.run と Runtime.makeApplication は、その行が lint で指摘され、起動の口では指摘されない":
          FOLDKIT_ONLY,
      },
    },
  "web/foldkit/app/__tests__/start-application.types.test.ts": {
    newFile: "web/src/app/__tests__/dashboard-application.story.test.ts",
    reasonByOmittedName: {
      "application の起動は、Command が使う service の Layer を必ず受け取り、devTools と失敗の画面を呼び手に決めさせない (typecheck で検査する)":
        FOLDKIT_ONLY,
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
        ([oldFile, { newFile }]) => [oldFile, ...[newFile].flat()],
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

  it("旧い tree の試験の file は、全て表に載っている", () => {
    const { stdout } = spawnSync(
      "git",
      ["ls-files", "web/foldkit/**/*.test.ts"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );

    expect(Object.keys(COUNTERPART_BY_OLD_FILE).sort()).toEqual(
      stdout.trim().split("\n").sort(),
    );
  });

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
                [newFile].flat().flatMap(namesOf),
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
