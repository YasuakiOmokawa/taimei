# E2E テスト

Playwright + Docker Compose で taimei + taimei-auth (認証サーバー) を統合的に検証する。

## 構成

```
docker-compose.e2e.yml
├── include: @taimei-code/auth-client-non-production の compose の断片 (taimei-auth と auth の DB。設定は taimei-auth.env)
│   └── taimei-auth     (port 3100, alias: auth.taimei-code.localhost)
├── e2e-postgres        (taimei の DB, port 5433)
├── e2e-application     (taimei の SPA と Worker を wrangler dev で配る, port 3001, alias: app.taimei-code.localhost)
└── e2e                 (Playwright。root の本番以外の package を read-only で mount する)
```

host に開ける port は Playwright UI の 9323 だけなので、開発用の compose と並行して動かせる。container は compose の `default` network の中で、`app.taimei-code.localhost` と `auth.taimei-code.localhost` を network alias で解決する。

container の中の Chromium は `*.localhost` を自分の loopback に向ける。そのため `playwright.config.ts` の `--host-resolver-rules` が app の host だけを `e2e-application` に向け、taimei-auth を含むほかの host は引けなくする (理由は [ADR-0009](../docs/adr/0009-pin-taimei-auth-by-sdk-version.md))。

何を e2e に置くかは [ADR-0015](../docs/adr/0015-tests-observe-changes-as-text.md) が決める。

## 前提

### 1. `NPM_TOKEN`

taimei-auth の package (GitHub Packages, private) を image の build と root の `bun install` で取得するため `read:packages` 権限を持つ GitHub PAT が必要。環境変数で渡すか、プロジェクトルート `.env` に書く。無い時は `bun run e2e` が渡し方を出して止まる。image の build が `npm.pkg.github.com` の 401 で落ちる時は、渡した token が古い (環境変数は `.env` より優先される)。

### 2. taimei-auth

`docker-compose.e2e.yml` は root の `node_modules` にある `@taimei-code/auth-client-non-production` の compose の断片を `include:` し、taimei-auth に渡す値は `taimei-auth.env` に書く。taimei-auth の version は root の SDK (`@taimei-code/auth-client`) とこの package の version で決まる (ADR-0009)。compose の前に次を済ませる。

- root で `bun install` する
- `/opt/homebrew/bin/gh auth token | docker login ghcr.io -u <GitHub の user> --password-stdin` する。断片の image は private
- 断片の image は linux/amd64 だけで、arm64 の host では emulation で動く

### 3. TLS 復号 proxy 配下の場合

proxy の CA を `certs/palo-root.pem` に置く (gitignore 済み)。無いと image build 中の `bun install` / `npm ci` が `SELF_SIGNED_CERT_IN_CHAIN` で落ちる。git worktree の `certs/` に pem が無い時は、`bun run e2e` が主の worktree の `certs/` から写す。

## 実行

```bash
bun run e2e
bun run e2e 'npx playwright test --grep "プライバシーポリシー" --reporter=line --retries=0'
```

2 行目は spec を絞る時の形である。`scripts/e2e.sh` は、project `taimei-e2e` の前回の volume を消してから (`down --volumes`)、build して流す。project を分けるのは、開発用の compose と volume・network を混ぜないためである。volume を毎回消すのは、taimei-auth の DB に前回の利用者と事業所を残さず、Postgres の init の script (`db/local-app-role.sql`) を必ず流すためである。

container と volume を残したくない時は、`docker compose -p taimei-e2e -f docker-compose.e2e.yml down --volumes` を流す。

## ログの確認

- Playwright の HTML report: `e2e/playwright-report/index.html`
- 失敗した時の DOM の snapshot と trace: `e2e/test-results/<test-name>/` の `error-context.md` と `trace.zip`

browser で認証の流れを手で動かす時は、e2e でなく開発用の compose (`docker-compose.yml`) を使う (root の `README.md`)。
