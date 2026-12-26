# E2E テスト

Playwright で、taimei と taimei-auth (認証 server) をつないで検証する。

## 構成

`testing/e2e.ts` が次を host の process で起こし、終わると全部を消す。

- taimei-auth の試験用の server (`taimei-auth-testing`)。`e2e/taimei-auth.env` の値を渡す
- taimei の画面を起動のたびに別の置き場へ build し、Worker (`wrangler dev`) が配る。DB には role `taimei_app` でつなぎ、RLS を通る
- 2 つの DB。`docker-compose.yml` の `test_db` の中に、起動のたびに作る

port と DB の名前は起動のたびに変わるので、開発環境や別の e2e と同時に流せる。どちらの server も `127.0.0.1` だけで待ち受ける。

browser が引ける host は taimei だけである (理由は [ADR-0009](../docs/adr/0009-pin-taimei-auth-by-sdk-version.md))。何を e2e に置くかは [ADR-0015](../docs/adr/0015-tests-observe-changes-as-text.md) が決める。

## 前提

- root で `NPM_TOKEN` を渡して `bun install` する (root の `README.md` の「前提」)
- Docker が動いている。`bun run e2e` が `test_db` を起こす
- TLS を復号する proxy の配下では、proxy の CA の path を環境変数 `NODE_EXTRA_CA_CERTS` に入れておく。無いと browser の取得が `SELF_SIGNED_CERT_IN_CHAIN` で落ちる
- `e2e/node_modules` が残っていれば消す。Playwright が 2 つ読まれて、試験が始まらない

## 実行

```bash
bun run e2e
bun run e2e public.spec.ts --grep "プライバシーポリシー" --retries=0
```

引数は `playwright test` にそのまま渡る。`--headed`・`--ui`・`--debug` には、先に `bunx playwright install chromium` が要る (`bun run e2e` が入れるのは headless の browser だけ)。

落ちた時は、server の log、trace、HTML の report の置き場を最後に出す。

browser で認証の流れを手で動かす時は、開発環境を使う (root の `README.md`)。
