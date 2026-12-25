# ADR-0014: 画面を effect/ui で書き、Foldkit をやめる

- **Status**: Accepted
- **Date**: 2026-12-26
- **References**: #756 (設計と、比べた案)、移行は #762〜#793、[ADR-0012](./0012-web-foldkit.md) (Foldkit の 2 つの application と domain の境界)、[ADR-0013](./0013-feature-flags-by-flagship.md) (移行の間の出し分け)

この ADR は、ADR-0012 のうち Foldkit に依る決定 (application の起動、prerender、`web/` の lint) を置き換える。application を 2 つに分けること、cache の持ち方、domain の境界は ADR-0012 のまま残る。

## Context

Foldkit の後継の effect/ui が、effect 4.2.0 から `effect` の package に同梱された。画面の framework と effect の版を別々に合わせる必要が無くなり、書き方の参照も、入れた版の effect の文書 1 か所になる。

## Decision

### 状態の持ち主

- 取得と更新の Command は application (`DashboardApp`) が走らせる。effect/ui は、component が画面から消えると、その component が走らせている Command を止める。page に持たせると、送信の途中で別の画面へ移った更新が止まる
- page は props で cache と更新の状態を受け、event で操作を返す。page の Model に置くのは、下書きのように page を離れたら捨てる状態だけにする

### cache

- ADR-0012 の規則のまま、[`cache-slot.ts`](../../web/src/dashboard/cache-slot.ts) の形で application の Model に持つ。effect/ui の `Query` は使わない。`Query` は focus と再接続で取り直し、古くした後も前の値を返すので、ADR-0012 の規則と合わない

### application の起動と境界

- application を起動するのは [`started-in-root.ts`](../../web/src/app/started-in-root.ts) の `startedInRoot` だけにする。`#root` の中身を空にしてから描く。`BrowserHost.mount` は `#root` の中身を残すので、空にしないと prerender の本文と 2 つ並ぶ
- dashboard の router は base を `/dashboard` にする。base の外への link は横取りされず document を読み直すので、「application の間は document を読み直して移る」が構造になる
- 公開ページは知らない path も Not Found として受けるので、`/auth` や `/dashboard` への link には `rel="external"` が要る。無いと、document を離れずに Not Found を描く。型や lint では止まらない。今ある `/auth` への link は [`button-view.ts`](../../web/src/shared/ui/button-view.ts) の部品が付ける
- router の読み上げ (`announce`)、focus の移動 (`focus`)、component の状態の復元 (`restore`) は無効にする。Foldkit の時と振る舞いを変えないため
- scroll は router に任せる。link で移ると先頭へ、戻る・進む・読み直しでは前の位置へ動く。`scroll: false` で切ると、link で移った時に先頭へ戻らなくなる
- 画面が落ちた時は `fallback` が文言を描く。`fallback` は node だけを返すので、title はその時の画面のままになる

### prerender

- build の時に `HtmlServer.renderToHtml` で描く ([`prerender.ts`](../../web/prerender.ts))。hydrate しないことは ADR-0012 と同じ
- footer の年は props で渡す。prerender は build の時の年、client は起動の時の年を使うので、年の無い footer を描く状態が無い

### browser の storage の例外

- web は browser の storage を使わない。例外は effect/ui の `BrowserRouter` が scroll の位置を書く `sessionStorage` の `effect/ui/scroll` だけである。画面の値は入らない

### 規則の守り方

Foldkit の lint の 37 件が止めていた誤りを、effect/ui の code で 1 件ずつ書いて測った (#777)。

| 守り方 | 件数 | 止まる誤り |
|---|---|---|
| 型か構造 | 12 | 子の event を包まずに親へ流す・親が子の Model を書く・親が子の Message や `update` を使う・Message に余分な欄を足す・Command を object literal で作る・Message でない結果の Command を渡す・`Message.Clicked({})`・`freezeModel: false`・1 つの要素に `onMount` を 2 つ付ける、など |
| repo に足した lint の規則 | 3 | view で browser の global を読む・`update` を `switch` で書く・`onclick` などの属性に文字列を書く |
| 止まらない | 22 | 並べ替える行に key を付けない・`update` で時刻や乱数を読む・module の最上位に `let` を置く・view の中で component を定義する (この 4 つは試験で見つかる)、新しいタブの link に `rel` を付けない (今の browser が補う)、web に使う所が無い API の誤り、名前の付け方と書き方だけの違い |

- 止まらない 22 件に lint の規則を足さない。足すのは、security の境界を守る時か、実際に起きた不具合の再発を止める時だけにする。22 件が不具合になった記録は無い。起きた時に、その不具合を添えて足す
- effect/ui のために足した規則は、使ってよい file を絞る import の制限 (`oxlint.config.mts` の `WEB_SRC_RESTRICTED_IMPORTS`) と、`lint/oxlint-plugin.mts` の `taimei/effect-ui-*` などの rule である。何を止めるかは文言と `lint/__tests__/oxlint-rule-scopes.test.ts` にある
- 全件の表は #777 の PR (#811) の本文にある

## JS の大きさ

測り方は ADR-0012 と同じ (`bun run build` の出力の、入口と各 application から import を辿った chunk。gzip は node の `zlib.gzipSync` の既定)。移行の後は `main` `ba3aa189f` の build で、本番の入口 (`assets/index-CuV0Kkwl.js`) と同じ hash である。

| | 圧縮前 (byte) | gzip (byte) |
| :-- | --: | --: |
| Foldkit (ADR-0012)、公開ページが読む JS | 380,079 | 125,888 |
| Foldkit (ADR-0012)、dashboard が読む JS | 472,306 | 152,171 |
| Foldkit (ADR-0012)、合計 | 483,995 | 156,984 |
| effect/ui、公開ページが読む JS | 360,999 | 125,495 |
| effect/ui、dashboard が読む JS | 441,993 | 152,000 |
| effect/ui、合計 | 449,855 | 155,486 |

ADR-0012 の値は 2026-11-14 の版で、その後の画面の変更を含まない。

## Consequences

- 画面の framework の版は effect の版と一緒に上がる。effect/ui は `@stability experimental` で、effect の minor の更新で API が変わりうる。版は範囲を付けずに固定し、`src/__tests__/effect-package-versions.test.ts` が見る
- 書き方の参照は、入れた版の effect の文書と source (`node_modules/effect`) だけになる。Foldkit の source の写し (`repos/foldkit/`) は消した
- 更新の応答を待つ間に別の画面へ移って戻ると、送っていない下書きと、ほかの更新の失敗の文言は消える。送った値は残る
- 本番での段階的な公開 (自分の事業所で 3 日、全体で 7 日) は行わず、staging の確認だけで全員に出した (#760)

移行の後に残した判断:

- router の読み上げと focus の移動を有効にするか。画面の読み上げを使う人の体験が変わるので、移行とは別に決める
- ADR-0012 の Consequences にある #708 の点
