# ADR-0009: e2e が使う taimei-auth を SDK の version で固定し、SDK に入った compose の断片で起動する

- **Status**: Accepted (2026-10-20、改訂 2026-10-22 でこの決定を開発環境にも広げた)。taimei-auth を submodule の commit で固定する以前の決定 (ADR-0003。文書は消し、git の履歴に残る) を置き換えた
- **References**: #631、#646、#725、taimei-auth の ADR-0020

## Context

e2e と開発環境は、認証の server である taimei-auth につなぐ。taimei が taimei-auth の起動の command・内部の環境変数・DB を自分の compose に書くと、taimei-auth が内部を変えるたびに taimei の e2e が落ちる。version を固定する場所が SDK (`@taimei-code/auth-client`) と server で分かれると、片方だけを上げる間、e2e は新しい経路を通らない。

## Decision

- e2e と開発用の compose は本番以外の package `@taimei-code/auth-client-non-production` に入っている compose の断片を `include:` する。taimei-auth に渡すのは `e2e/taimei-auth.env` の `TAIMEI_AUTH_*` だけで、2 つの compose が同じ file を使う。session の署名の鍵は断片の既定値を使う
- taimei-auth の version は root の `package.json` の `@taimei-code/auth-client` と本番以外の package で固定する。2 つの version は同じにし、Dependabot は 1 つの group で上げる。submodule は使わない
- e2e の container は root の本番以外の package を read-only で mount する。e2e の package には足さない
- CI は compose の前に root で `bun install` し、`docker login ghcr.io` する。どちらも `NPM_TOKEN` (`read:packages`) を使う
- browser が taimei-auth に届くよう、開発用の compose だけが host の 3100 を開く (`docker-compose.taimei-auth-port.yml`)
- `bun run up:auth-dev` は、同じ machine で動く taimei-auth の開発環境 (working tree) につなぐ。`docker compose up` と e2e は試験用の image につなぐ
- e2e の browser は taimei-auth の host を解決しない。taimei-auth の画面に依存する試験を書けないようにするためである

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| e2e のたびに taimei-auth の main を clone する | taimei-auth の merge が taimei の全 branch の e2e にすぐ波及し、落ちた原因を切り分けられない |
| submodule の commit で固定する (以前の決定) | version を固定する場所が SDK と submodule の 2 か所になる |
| workflow に SHA を書くか、定期の workflow で SHA を上げる | 手で上げるのは忘れる。`GITHUB_TOKEN` が作った PR は CI を起動せず、PAT などの権限が要る |
| e2e を root の workspace に入れて mount をやめる | lockfile と `node_modules` を共有し、アプリの image に試験用の package が入る |

## Consequences

- taimei-auth の server だけの変更は次の SDK の release まで taimei に届かない。代わりに、SDK と違う version の server と走ることは無い
- Dependabot の secret にも `NPM_TOKEN` が要る。無いと、SDK を上げる PR の e2e が `bun install` と `docker login` で落ちる
- e2e の spec は本番以外の package を root から借りるので、`.fallowrc.json` の `ignoreDependencies` に入れる
- 手元で開発環境か e2e を動かす前に、root の `bun install` と GHCR への login が要る (`e2e/README.md` の「前提」)
