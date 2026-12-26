# Taimei

## 前提

- `.env` に `NPM_TOKEN=<read:packages 権限の GitHub PAT>`。root の `bun install` が使う
- root で `bun install`
- Node.js 24、Bun 1.4 以降、`lsof` がある
- Docker が動いている。使うのは PostgreSQL の container だけ
- port 3001 / 3100 / 5433 / 5436 が空いている

## 開発環境

```console
bun run dev
```

`http://app.taimei-code.localhost:3001/dev-home` で開発用アカウントを選んでログインする (Chrome で確かめている)。前面で動き続け、Ctrl-C で止まる。

- `src/` と `web/src/` を直すと、起動し直さずに反映する。migration・`web/public/`・package を変えた時は起動し直す
- Worker と taimei-auth の log は端末に出る
- フィーチャーフラグは、初めはどれも off。Local Explorer (http://localhost:3001/cdn-cgi/local/explorer/flagship/FLAGS) で、[`src/feature-flag-registry.ts`](./src/feature-flag-registry.ts) の名前の flag を作って切り替え、画面を読み直す
- DB とフィーチャーフラグは止めた後も残る。空にするのは、止めてから `bun run dev:reset`
- DB は `localhost:5433` の `taimei` (利用者 `postgres`、パスワード `password`)。Worker は RLS を通る role `taimei_app` でつなぐ

### taimei-auth の開発環境につなぐ

作業中の taimei-auth と、そこで切り替えたフィーチャーフラグを、taimei の画面で確かめる。

```console
bun run up:auth-dev
```

- taimei-auth の開発環境を先に起動する。答えないと、起動はすぐに止まる
- 開発環境が動いている間、`bun run dev` は port 3100 が使用中なので起動しない
- taimei の DB は 2 つの起動で共通。片方の起動で作った利用者と事業所は、もう片方では出ない。定期処理 (`/cdn-cgi/handler/scheduled`) を流すと、その起動の auth が事業所の所属を返さない利用者のチームの割り当ては消える

## E2E

`e2e/README.md`
