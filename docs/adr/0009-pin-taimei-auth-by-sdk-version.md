# ADR-0009: e2e と開発環境が使う taimei-auth を SDK の version で固定し、本番以外の package に入ったもので起動する

- **Status**: Accepted (2026-10-20、改訂 2026-10-22 でこの決定を開発環境にも広げ、改訂 2026-12-26 で e2e の起動を compose の断片から package の command に替えた)。taimei-auth を submodule の commit で固定する以前の決定 (ADR-0003。文書は消し、git の履歴に残る) を置き換えた
- **References**: #631、#646、#725、#837、taimei-auth の ADR-0020

## Context

e2e と開発環境は、認証の server である taimei-auth につなぐ。taimei が taimei-auth の起動の command・内部の環境変数・DB を自分の compose に書くと、taimei-auth が内部を変えるたびに taimei の e2e が落ちる。version を固定する場所が SDK (`@taimei-code/auth-client`) と server で分かれると、片方だけを上げる間、e2e は新しい経路を通らない。

## Decision

- e2e と `bun run qa:serve` は本番以外の package `@taimei-code/auth-client-non-production` の command `taimei-auth-testing` で、開発用の compose は同じ package の compose の断片の `include:` で、taimei-auth を起動する。どちらも `e2e/taimei-auth.env` の `TAIMEI_AUTH_*` を渡す (e2e と `qa:serve` は、起動のたびに変わる URL と port だけを上書きする)。session の署名の鍵は package の既定値を使う
- taimei-auth の version は root の `package.json` の `@taimei-code/auth-client` と本番以外の package で固定する。2 つの version は同じにし、Dependabot は 1 つの group で上げる。submodule は使わない
- CI の `bun install` は `NPM_TOKEN` (`read:packages`) を使う
- browser が taimei-auth に届くよう、開発用の compose だけが host の 3100 を開く (`docker-compose.taimei-auth-port.yml`)
- `bun run up:auth-dev` は、同じ machine で動く taimei-auth の開発環境 (working tree) につなぐ。`docker compose up` は試験用の image に、e2e は同じ version の `taimei-auth-testing` につなぐ
- e2e の browser は taimei-auth の host を解決しない。taimei-auth の画面に依存する試験を書けないようにするためである

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| e2e のたびに taimei-auth の main を clone する | taimei-auth の merge が taimei の全 branch の e2e にすぐ波及し、落ちた原因を切り分けられない |
| submodule の commit で固定する (以前の決定) | version を固定する場所が SDK と submodule の 2 か所になる |
| workflow に SHA を書くか、定期の workflow で SHA を上げる | 手で上げるのは忘れる。`GITHUB_TOKEN` が作った PR は CI を起動せず、PAT などの権限が要る |
| e2e も compose の断片で起動する (以前の決定) | CI の待ち時間の大半を image の取得と build、container の停止が占めていた。試験 23 件は 221 秒のうち 9 秒だった (#835) |

## Consequences

- taimei-auth の server だけの変更は次の SDK の release まで taimei に届かない。代わりに、SDK と違う version の server と走ることは無い
- Dependabot の secret にも `NPM_TOKEN` が要る。無いと、SDK を上げる PR が `bun install` で落ちる
- 手元で開発環境を動かす前に、root の `bun install` と GHCR への login が要る (root の `README.md` の「前提」)。e2e と `qa:serve` に要るのは `bun install` と、PostgreSQL の container だけである
