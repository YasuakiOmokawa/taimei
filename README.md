# Taimei

## 前提

- root で `bun install` と `docker login ghcr.io` (手順は `e2e/README.md` の「前提」)
- `.env` に `NPM_TOKEN=<read:packages 権限の GitHub PAT>`
- port 3001 / 3100 / 5433 / 5434 が空いている

## 開発環境

```console
docker compose up --build --watch
```

`http://app.taimei-code.localhost:3001/dev-home` で開発用アカウントを選んでログインする (Chrome で確かめている)。

- DB は `docker compose down` の後も残る。空にするのは `docker compose down -v`
- SDK を上げたら watch を起動し直す
- 画面だけを直すときは `bun run dev`

## E2E

`e2e/README.md`

## 型チェック

`bun run typecheck`。`UnsupportedTargetPackageVersionError` で止まったら、`typescript` を `node_modules/@effect/tsgo/README.md` の Supported Package Versions の版へ、`@effect/tsgo` と一緒に上げる。
