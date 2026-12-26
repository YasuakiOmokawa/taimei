# taimei

## 確かめ方

- 終える前に `bun run check` を通す。CI と同じ検査 (`scripts/checks.ts` の表) を並べて流す。1 つだけなら `bun run check unit` のように名前を渡す。
- e2e だけを spec を絞って流すのは `bun run e2e` (前提は `e2e/README.md`)、手元で taimei-auth と一緒に配信して画面を確かめるのは `bun run qa:serve` (前面で動き続ける。agent は background で流す。ログインと止め方は、起動の後の出力に出る)。

## staging と本番

- staging と本番の資源は `infra/alchemy.run.ts` が alchemy v2 で宣言する。alchemy の API は固定した版の source (`node_modules/@alchemy.run/cloudflare/src`) で確かめてから書く (v2 は学習データの以前の alchemy と違う)。
- 定義に載せない手作業と、消して作り直す手順は `docs/runbook/staging.md`。
- 日々の変更と、IaC の外に残るものは `docs/runbook/production.md`。
