# Taimei

## 前提

- `.env` に `NPM_TOKEN=<read:packages 権限の GitHub PAT>`。package の install と image の build が使う
- root で `bun install`
- `/opt/homebrew/bin/gh auth token | docker login ghcr.io -u <GitHub の user> --password-stdin`。開発環境と `bun run qa:serve` が使う taimei-auth の image は private で、linux/amd64 だけなので、arm64 の host では emulation で動く
- TLS を復号する proxy の配下では、proxy の CA を `certs/palo-root.pem` に置く (gitignore 済み)。無いと image の build が `SELF_SIGNED_CERT_IN_CHAIN` で落ちる
- port 3001 / 3100 / 5433 / 5436 が空いている

## 開発環境

```console
docker compose up --build --watch
```

`http://app.taimei-code.localhost:3001/dev-home` で開発用アカウントを選んでログインする (Chrome で確かめている)。

- フィーチャーフラグは、初めはどれも off。Local Explorer (http://localhost:3001/cdn-cgi/local/explorer/flagship/FLAGS) で、[`src/feature-flag-registry.ts`](./src/feature-flag-registry.ts) の名前の flag を作って切り替え、画面を読み直す
- DB は `docker compose down` の後も残る。空にするのは `docker compose down -v`
- SDK と本番以外の package (`@taimei-code/auth-client-non-production`) を上げたら watch を起動し直す
- 画面だけを直すときは `bun run dev`

### taimei-auth の開発環境につなぐ

作業中の taimei-auth と、そこで切り替えたフィーチャーフラグを、taimei の画面で確かめる。挙動は `node_modules/@taimei-code/auth-client-non-production/README.md` の「開発環境につなぐ」に書いてある。

```console
bun run up:auth-dev
```

- Docker Compose 2.24 以上が要る
- taimei-auth の開発環境を先に起動する。落とす時は taimei を先に落とす
- `docker compose up` の起動と切り替える時は、`docker compose down` してから起動し直す
- 開発環境を落としているとすぐに、container を止めているだけだと約 1 分で、起動が失敗する
- 開発環境が動いている時に `docker compose up` で起動すると、port 3100 の取り合いで止まり、DB の container が残る (`docker compose down` で落とす)
- taimei の DB は 2 つの起動で共通。試験 API で作った利用者と事業所は、もう片方の起動では出ない。定期処理 (`/cdn-cgi/handler/scheduled`) を流すと、その起動の auth が事業所の所属を返さない利用者のチームの割り当ては消える

## E2E

`e2e/README.md`
