# ADR-0006: Next.js をやめ、Static Assets の SPA と Hono の Worker で配る

- **Status**: Accepted (2026-10-10)。画面の書き方と prerender の描き方は [ADR-0014](./0014-web-effect-ui.md)、API の書き方は [ADR-0007](./0007-spa-api-contract-and-effect-atom.md) が定める

## Context

taimei-auth は Cloudflare Workers (Free) で動き、taimei も Workers Free に載せる。Next.js のまま載せると、server で React を描く分の CPU が Free の上限 10ms を超える (星取表のセル 300 個で +9.5ms)。SSR が要る読み手はいない。動的な画面はログインの後だけで、公開ページ (`/`・`/privacy`) は build の時に描けば足りる。

## Decision

- 画面は SPA (`web/`) にして Workers の Static Assets で配る。画面の遷移では Worker を起動しない (`not_found_handling: "single-page-application"`)
- Worker に届くのは `run_worker_first` に並べた path だけである。配列にすると `Sec-Fetch-Mode` での振り分けが止まり、並べていない path は fetch でも Static Assets が返すので、Worker が返す path は全て並べる
- `/auth` と `/auth/*` は Worker が redirect する。SPA で返すと、JS が動くまで `/` の prerender が見え、SPA が taimei-auth の URL を持つことになる
- 公開ページは build の時に prerender する。`/privacy` は `privacy.html` に書く (`privacy/index.html` は `/privacy/` へ redirect する)
- API は Hono + Effect の Worker (`src/worker.ts`) にする。DB は Hyperdrive 越しの Neon (ap-southeast-1)
- 手元と e2e では SPA を build して `wrangler dev` で配る
- 配置は taimei-auth に揃える (`src/` は Worker、`web/` は SPA、`db/`)

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| Next.js のまま Workers Paid にする | Free で運用すると決めている |
| TanStack Start | 主な価値の SSR と route ごとの prerender が要らない。server function の境界で Effect の型付きの失敗が途切れる |

## Consequences

- データは API の JSON で届くので、応答にはその人が見てよい項目だけを載せる
