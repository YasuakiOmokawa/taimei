# ADR-0014: 画面を effect/ui で書き、Foldkit をやめる

- **Status**: Accepted (2026-12-26)。[ADR-0012](./0012-web-foldkit.md) の画面の framework を置き換えた
- **References**: #756 (設計と、比べた案)、#777

## Context

画面は Foldkit で書いていた。画面の code に課す規則のうち、型か構造が止める割合が React より高いためである。Foldkit の後継の effect/ui が effect 4.2.0 から `effect` の package に同梱された。画面の framework と effect の version を別々に合わせる必要が無くなり、書き方の参照も、入れた version の effect の文書と source (`node_modules/effect`) の 1 か所になる。

## Decision

### 状態の持ち主

- 取得と更新の Command は application (`DashboardApp`) が走らせる。effect/ui は、component が画面から消えると、その component が走らせている Command を止める。page に持たせると、送信の途中で別の画面へ移った更新が止まる
- page は props で cache と更新の状態を受け、event で操作を返す
- 下書きは form の component (`web/src/dashboard/*-form.ts`) が持つ。form を開き直した時に、送ったがまだ保存できていない値を戻すことと、保存した後に要らなくなった下書きを消すことは、form の中だけで行う。page は入力の欄を直に描かない (lint の `fields-only-in-forms` が止める)
- ログインが切れた時と session が変わった時は、API の呼び出し ([`api-result.ts`](../../web/src/shared/api-result.ts)) が document を離れ、呼び出しは完了しない。呼ぶ側が受けるのは成功と失敗だけである

### cache

- ADR-0012 の規則のまま、[`cache-slot.ts`](../../web/src/dashboard/cache-slot.ts) の形で application の Model に持つ。effect/ui の `Query` は使わない。`Query` は focus と再接続で取り直し、古くした後も前の値を返すので、ADR-0012 の規則と合わない

### application の起動と境界

- application は [`started-in-root.ts`](../../web/src/app/started-in-root.ts) の `startedInRoot` で起動する。`#root` の中身を空にしてから描く。`BrowserHost.mount` は `#root` の中身を残すので、空にしないと prerender の本文と 2 つ並ぶ
- dashboard の router は base を `/dashboard` にする。base の外への link は横取りされず document を読み直す
- 公開ページは知らない path も Not Found として受けるので、`/auth` や `/dashboard` への link には `rel="external"` が要る。無いと、document を離れずに Not Found を描く。型や lint では止まらない。`/auth` への link は [`button-view.ts`](../../web/src/shared/ui/button-view.ts) の部品が付ける
- router の読み上げ (`announce`)、focus の移動 (`focus`)、component の状態の復元 (`restore`) は無効にする
- scroll は router に任せる。link で移ると先頭へ、戻る・進む・読み直しでは前の位置へ動く。`scroll: false` で切ると、link で移った時に先頭へ戻らなくなる
- 画面が落ちた時は `fallback` が文言を描く。`fallback` は node だけを返すので、title はその時の画面のままになる

### prerender と storage

- build の時に `HtmlServer.renderToHtml` で描く ([`prerender.ts`](../../web/prerender.ts))。client は hydrate しない
- footer の年は props で渡す。prerender は build の時の年、client は起動の時の年を使うので、年の無い footer を描く状態が無い
- web は browser の storage を使わない。例外は effect/ui の `BrowserRouter` が scroll の位置を書く `sessionStorage` の `effect/ui/scroll` だけで、画面の値は入らない

### lint で守る範囲

Foldkit の lint の 37 件が止めていた誤りを effect/ui の code で 1 件ずつ書いて測ると (#777)、型か構造が 12 件を止める。残りに lint の規則を足すのは、security の境界を守る時か、実際に起きた不具合の再発を止める時だけにする。37 件のうちこれに当たるのは、`onclick` などの属性と `innerHTML` に文字列を書くと、利用者の入力が script になる 1 件である。残りの 24 件は止めない。37 件のほかに足した規則と、足した理由 (守る境界か、再発を止める不具合) は `lint/oxlint-plugin.mts` の `guards` にある。

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| Foldkit のまま | framework と effect の version を別々に合わせ続ける |
| React に戻す | 画面の code に課す規則のうち、型か構造が止める割合が低い (7%。Foldkit は 20%) |

## Consequences

- 画面の framework の version は effect と一緒に上がる。effect/ui は `@stability experimental` で、effect の minor の更新で API が変わりうる。version は範囲を付けずに固定する
- 止めない誤りには、並べ替える行に key を付けない、`update` で時刻や乱数を読む、module の最上位に `let` を置く、view の中で component を定義する、がある。起きた時に、その不具合を添えて規則か試験を足す
- 更新の応答を待つ間に別の画面へ移って戻ると、送っていない下書きと、ほかの更新の失敗の文言は消える。送った値は残る
- router の読み上げと focus の移動を有効にするかは、画面の読み上げを使う人の体験が変わるので、まだ決めていない
