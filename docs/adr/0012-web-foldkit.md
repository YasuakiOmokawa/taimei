# ADR-0012: 画面を Foldkit の 2 つの application で書き、web の domain の境界を型にする

- **Status**: Accepted
- **Date**: 2026-11-14
- **一部置き換え** (2026-12-26、#793): Foldkit に依る決定 (application の起動、prerender の描き方、`web/` の lint) は [ADR-0014](./0014-web-effect-ui.md) が置き換えた。application を 2 つに分けること、cache の持ち方、domain の境界の決定は残る
- **References**: ADR-0006 (Static Assets の SPA と Worker)、ADR-0007 (SPA の API 契約)、taimei-auth の ADR-0023 (https://github.com/taimei-code/taimei-auth/blob/main/docs/adr/0023-web-foldkit.md)、taimei-auth の ADR-0025 (https://github.com/taimei-code/taimei-auth/blob/main/docs/adr/0025-web-domain-project-references.md)。移行は #666 とその子 issue (#667〜#688)

この ADR は ADR-0006 の router と prerender の決定と、ADR-0007 の「画面のデータ取得は Effect Atom」「router は TanStack Router」の決定を置き換える。ADR-0007 の API の契約の決定は残る。

## Context

画面は React・TanStack Router・Effect Atom で書いていた。taimei-auth は、web の規則のうち型か構造が止める割合を比べて Foldkit に移した (taimei-auth の ADR-0023。React は 7%、Foldkit は 20%)。taimei は「taimei-auth と揃えられるものは揃える」に従い、同じく Foldkit に移した。Foldkit を選んだ理由は taimei-auth の ADR-0023 にあり、ここでは繰り返さない。

この ADR には taimei だけの判断を書く。

## Decision

### application を 2 つに分ける

- application `public` は `/`・`/privacy`・知らない path を受け、application `dashboard` は `/dashboard` の下を受ける
- 入口 (`web/src/main.ts`) が path で 1 つだけを dynamic import して起動する。公開ページは dashboard の JS を読まない
- 2 つの application の間は document を読み直して移る。link の扱い (自分の route は画面の中で移り、ほかは document を読み直す) は `web/foldkit/app/document-navigation.ts` の 1 か所が決める (#793 で変えた。下の「#793 で変えたこと」)

### prerender の形

- build の時に、application `public` の起動の Command を済ませた Model を `renderToString` (`isHydratable: false`) で描き、`index.html` と `privacy.html` に書く (`web/foldkit/prerender.ts`)。footer の年も HTML に入る (#793 で変えた。下の「#793 で変えたこと」)
- client は hydrate せず、`Runtime.run` が描画済みの `#root` を置き換える。起動の描画には年が無いが、Command の結果が次の frame で入るので、年の無い footer は paint されない (e2e の `public.spec.ts` が見る) (#793 で変えた。下の「#793 で変えたこと」)
- prerender していない path では、`web/index.html` の script が `#root` を空にしてから JS が描く。ランディングページは見えない

### cache の持ち方

- dashboard の cache は application `dashboard` の Model に 4 つ (自分・チームの一覧・チーム・メンバーの一覧) を持つ。browser には永続しない
- route に入る時、値が無ければ取得を待ち、在れば先に出して裏で取り直す。更新で cache を古くした後は、前の値を出さずに取り直しを待つ
- 取得の Command は要求の番号を結果に載せ、cache の番号と違う応答は捨てる (後から始めた取得の値が残る)
- link に hover すると、値が無い時だけ先読みする。先読みした cache は、次に入る 1 回は取り直さない
- 更新は、何を変えたか (`ChangedByMutation`) を省けない形で宣言し、application がそれを cache に反映する
- `web/index.html` が JS を待たずに始めた fetch は、client が GET の同じ path に 1 回だけ使う
- ADR-0007 の Consequences の 3 つ (focus と再接続での取り直し、失敗した読み取りの再試行、値が同じ取り直しで描き直さないこと) は、今もしない

### `web/` だけ oxlint

- `web/` の lint は oxlint (Foldkit の plugin と `lint/oxlint-plugin.mts` の `taimei/*` の rule) だけにし、それ以外は Biome にする。format はどちらも Biome (#741 で変えた。下の「#741 で変えたこと」) (#793 で変えた。下の「#793 で変えたこと」)
- Foldkit は規則を oxlint の plugin で配り、server の規則は Biome の plugin (`biome-plugins/`) に既に在る。両方で同じ file を lint しない (#741 で変えた。下の「#741 で変えたこと」)

### domain の境界

- web の domain の境界は taimei-auth の ADR-0025 と同じ形で型にする。`web/domain-projects/` の project references を `bun run typecheck` が `tsc -b` で build し、参照していない project の file の import は TS6307 で落ちる
- 層は core・`shared`・domain (`landing`・`privacy`・`dashboard`)・domain の page と試験 (`<domain>.pages.json`)・`shared` の試験 (`shared.tests.json`)・`app` (`main.ts` を含む)。`shared` は core だけ、domain は `shared` と core だけ、page と試験は同じ domain と `shared` と `shared` の試験と core だけ、`shared` の試験は `shared` と core だけを参照する。`shared` の試験を参照するのは、どの domain の試験も使う helper (`web/src/shared/__tests__/effect-ui-runners.ts`) があるため (#772)。page が helper を import すると lint が止める。page を参照するのは `app` だけである。`web/src/__tests__/` (受け入れテストと repo を見る試験) はどの層にも入れず、`-p web` が型を見る
- Foldkit で書いた画面と試験は `web/foldkit/` に凍結してあり、`web/src/` には新しく書く画面と、両方が使う module だけを置く (#769)。`web/foldkit/` は 1 つの project (`foldkit.json`) で、参照するのは `app` だけである。中身を変えると `web/src/__tests__/foldkit-tree-frozen.test.ts` が落ちる (#793 で変えた。下の「#793 で変えたこと」)
- taimei-auth の構造の規則と、`web/src` の直下の dir が `web/domain-projects/` に定義を持つことは、`web/src/__tests__/web-structure.test.ts` が見る。規則と直し方は違反の文言にある
- taimei の core は契約 (`src/spa-contract.ts`) と、契約が使う値の file (`db/ids.ts`・`db/column-values.ts`・`src/feature-flag-registry.ts`) だけを `files` に並べる。`src/feature-flag-registry.ts` は #765 で足した。#711 で、契約が知る session を data (利用者の id・名前・role) だけにし、`src/services/` の型の import を外した。#709 の時点では契約を変えず、契約と、契約が型で辿る server の file (`src/services/`・`src/lib/`・`db/`) の計 16 file を並べていた

## JS の大きさ

本番の web の JS の大きさは、vite の manifest から、入口と各 application から import を辿って読み込む chunk の大きさを足して測った。移行の後は `main` `156eb696a` の build で、本番の入口 (`assets/index-D6S96pGd.js`) と同じ hash である。gzip は node の `zlib.gzipSync` の既定。

| | 圧縮前 (byte) | gzip (byte) |
| :-- | --: | --: |
| 移行の前 (#667。公開ページが読む JS も合計も同じ) | 588,978 | 190,766 |
| 移行の後、公開ページが読む JS | 380,079 | 125,888 |
| 移行の後、dashboard が読む JS | 472,306 | 152,171 |
| 移行の後、合計 | 483,995 | 156,984 |

- どの値も移行の前を下回る
- 移行の前の値の gzip の測り方は記録が無く、確かめられない。移行の後の値との差は約 17% で、測り方の違いで上下が入れ替わる大きさではない
- #699 の本文の値 (dashboard が読む JS の gzip 196,895 など) は `gzip -9` で測っており、上の表と測り方が違う

## Consequences

- 画面の規則のうち型と lint が止めるものが増え、書き方は taimei-auth と揃う。Foldkit の書き方は、入れた版の source と例 (`repos/foldkit/`) と、型・lint (`@foldkit/oxlint-plugin`) が示す。写していた skill は、比べた実験で効き目が見えず外した (`chore/agent-text-ablation`) (#793 で変えた。下の「#793 で変えたこと」)
- 境界の TS6307 は参照していない project の file を import したことを示す。意図しない依存 (別の domain や、`shared` から domain) なら import を直し、file を project の `include` や `files` に足して通さない。domain の新しい依存を意図するなら `references` を足す。契約は `src/services/` を import しない (`.fallowrc.json` の zone `contract` が止める)。契約が使う値の file を足した時だけ、core の `files` と zone `contract` に足す
- 参照される project は declaration を出す。export する推論の型が declaration に書けない時 (TS2742 など)、`-p web` は通り `tsc -b` だけが落ちる。export の型を書いて直す
- `landing` の project は今 page と試験しか持たず、include が何にも当たらない。include が何にも当たらない project は TS18003 で落ちるが、`references` を持つ project は落ちない (tsgo 7.0.2 で確かめた)。`landing` の `references` を外すか、TypeScript の版を上げて `landing` の project が TS18003 で落ちたら、原因はここである
- `bun run typecheck` は `tsc -b` の分だけ遅くなる (手元で全体 2 秒)
- 移行の後に残った点 (保存の Command の timeout、契約の外の失敗の記録、bfcache の復元、招待の行き先の 2 か所、font の差し替えで `/privacy` の見出しが動くこと、`app` が import しない page を見つけること) は #708 で扱う。core が列挙する server の file は #711 で減らした

## #741 で変えたこと (2026-12-18)

- repo 全体の lint を oxlint (`oxlint.config.mts`) だけにした。Biome (`biome.json`) は format と import の並び (`assist.organizeImports`) だけを見る。import の並びを Biome に残したのは、誰が書いても同じ見た目になる検査を減らさないため。流す順は `package.json` の `lint`
- Biome の plugin (`biome-plugins/` の grit 9 つ) は `lint/oxlint-plugin.mts` の `taimei/*` の rule に、`noRestrictedImports` の 6 つは `oxlint.config.mts` の `no-restricted-imports` に移し、文言はそのままにした。規則ごとの範囲は `oxlint.config.mts` の override が決める
- 設定は TypeScript で書き、`no-restricted-imports` は制限ごとに使ってよい file (`allowedIn`) を持つ表 (web の外と web) から生成する。使ってよい file では、その制限だけが外れ、ほかの制限は効き続ける。例外のために `oxlint-disable-next-line no-restricted-imports` を書くと、`taimei/disable-directive-names-rule-and-reason` が止める。使ってよい file を増やすのは表の `allowedIn`。範囲の試験が表の file ごとに確かめる
- Foldkit の規則は、凍結した `web/foldkit/` にだけ効く (#769 までは `web/` 全体)。`@foldkit/oxlint-plugin/recommended.json` の rule と override を、`oxlint.config.mts` が `web/foldkit/` の下に写して生成する。`taimei/*` の rule は `web/src/` と `web/foldkit/` の両方に効く。#770 から、Foldkit の API の名前を見る rule は `web/foldkit/` だけに、effect/ui の API の名前を見る rule は `web/src/` だけに効く。版を上げて rule が増えても、設定は書き直さない (#793 で変えた。下の「#793 で変えたこと」)
- `curly` と `no-unused-vars` など、web にだけ効いていた oxlint の汎用の規則は、repo 全体に効く。web の外で `{}` が抜けていた 83 か所は `oxlint --fix` で直した
- `taimei/no-code-comment` は web 全体に、同じ規則の `taimei/no-code-comment-outside-web` は web の外の test でない file (`db/`・`src/`・`infra/`・`testing/`・`scripts/`・`lint/`) に効く。web の外では `/** @effect-leakable-service */`・`// ponytail:`・`// shortcut:` の印も通す
- 決まった形でない lint の抑止は、`taimei/disable-directive-names-rule-and-reason` と `lint/__tests__/lint-suppression-form.test.ts` が止める。後者は file 全体の抑止で rule 自身を黙らせる書き方を oxlint の外で見る。`--report-unused-disable-directives` が、要らなくなった directive を挙げる
- 規則ごとに、今止めている file の範囲は変えていない。Biome と oxlint に同じ書き方の例を流して指摘の行を比べ、oxlint の方が多く止めるのは optional chain・型引数・括弧で包んだ値の書き方だけだった。規則ごとの範囲の中・除外・`web/` の path の試験は `lint/__tests__/oxlint-rule-scopes.test.ts` にある
- 後から広げたもの: `eq(t?.companyId, id)` を `taimei/company-filter-only` が止める。`no-restricted-imports` の group は `@sentry/**` のように深い subpath にも当たる。web の block の `oxlint-disable-next-line` は `taimei/no-code-comment` も止める。`taimei/no-brand-cast` は `as` の型の側だけを見て、式の側の文字列の `as CompanyId` を指摘しない

## #793 で変えたこと (2026-12-26)

- 画面を effect/ui で書き直し、Foldkit の依存・plugin・旧い画面 (`web/foldkit/`)・source の写し (`repos/foldkit/`) を消した。今の形は [ADR-0014](./0014-web-effect-ui.md) にある
- link の扱い: 自分の route へは画面の中で移り、ほかは document を読み直すことは変わらない。決めるのは effect/ui の router の route と base で、公開ページから `/auth` と `/dashboard` への link には `rel="external"` も要る
- prerender: hydrate しないことと、`index.html`・`privacy.html` に書くことは変わらない。描くのは [`prerender.ts`](../../web/prerender.ts) で、footer の年は props で渡す
- domain の project: `foldkit.json` は無い。ほかの層は変わらない
- lint: Foldkit の plugin と、Foldkit の API の名前を見る `taimei/*` の rule は無い
