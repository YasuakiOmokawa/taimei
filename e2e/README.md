# E2E テスト

Playwright + Docker Compose で taimei + taimei-auth (認証サーバー) を統合的に検証する。

## 構成

```
docker-compose.e2e.yml
├── include: 本番以外の package (@taimei-code/auth-client-non-production) の compose の断片 (taimei-auth と auth の DB。設定は taimei-auth.env)
│   └── taimei-auth     (port 3100, alias: auth.taimei-code.localhost)
├── e2e-postgres        (taimei DB, port 5433)
├── e2e-application     (taimei の SPA と Worker を wrangler dev で配る, port 3001, alias: app.taimei-code.localhost)
└── e2e                 (Playwright runner。root の本番以外の package を read-only で mount する)
```

host には port を公開しない (Playwright UI の 9323 のみ) ので、dev 環境の compose と並行して動かせる。Worker と Playwright の Node は compose の project の `default` network 内で `app/auth.taimei-code.localhost` を network alias で解決する。container の中の Chromium は `*.localhost` を自身の loopback に向けるので、`playwright.config.ts` の `--host-resolver-rules` で app の host だけを compose の service に向け、ほかの host を引けなくする (その理由と taimei-auth に届く要求は、`src/__tests__/taimei-auth-knowledge.test.ts` のうちブラウザの向け先を確かめる試験の名前に書いてある)。ブラウザはログインで受けた cookie (domain `.taimei-code.localhost`) を app の host に送る。

## 前提

### 1. `NPM_TOKEN`

taimei-auth の package (GitHub Packages, private) を image の build と root の `bun install` で取得するため `read:packages` 権限を持つ GitHub PAT が必要。環境変数で渡すか、プロジェクトルート `.env` に書く。無い時は `bun run e2e` が渡し方を出して止まる。image の build が `npm.pkg.github.com` の 401 で落ちる時は、渡した token が古い (環境変数は `.env` より優先される)。

### 2. taimei-auth

`docker-compose.e2e.yml` は root の `node_modules` にある `@taimei-code/auth-client-non-production` の compose の断片を `include:` し、taimei-auth に渡す値は `taimei-auth.env` に書く。taimei-auth を上げるのは root の SDK と本番以外の package の版上げだけ (ADR-0009)。compose の前に次を済ませる。

- root で `bun install` する
- `/opt/homebrew/bin/gh auth token | docker login ghcr.io -u <GitHub の user> --password-stdin` する。断片の image は private
- 断片の image は linux/amd64 だけで、arm64 の host では emulation で動く

### 3. TLS 復号 proxy 配下の場合

proxy の CA を `certs/palo-root.pem` に置く (gitignore 済み)。無いと image build 中の `bun install` / `npm ci` が `SELF_SIGNED_CERT_IN_CHAIN` で落ちる。git worktree の `certs/` に pem が無い時は、`bun run e2e` が主の worktree の `certs/` から写す。

## 実行

### 全テスト実行

```bash
bun run e2e
```

`scripts/e2e.sh` が、前回の volume を消してから (`down --volumes`)、project `taimei-e2e` で build して流す。project を分けるのは、dev compose (`docker-compose.yml`) と volume・network を混ぜないため。volume を毎回消すのは、taimei-auth の DB に前回の利用者と事業所を残さず、Postgres の init の script (`db/local-app-role.sql`) を必ず流すため。

### 特定 spec のみ実行 (高速)

```bash
bun run e2e 'npx playwright test --grep "プライバシーポリシー" --reporter=line --retries=0'
```

### Cleanup

```bash
docker compose -p taimei-e2e -f docker-compose.e2e.yml down --volumes
```

`bun run e2e` は始めに同じ片付けを行うので、手で流すのは container と volume を残したくない時だけ。

## ログの確認

### Playwright HTML report

`./playwright-report/index.html` (test 結果)
`./test-results/<test-name>/error-context.md` + `trace.zip` (失敗時の DOM snapshot / 再生)

## test 構成

| spec | 内容 |
|------|------|
| `public.spec.ts` | 公開ページ (`/`・`/privacy`) の表示と遷移。JS の前後で見た目が変わらないことを含め、console の error が 0 件 |
| `auth.spec.ts` | taimei-auth への誘導 (未ログイン、途中のログイン切れ、ランディングページのログイン、事業所の無い利用者)。taimei-auth の画面は開かず、遷移の要求の URL を見る |
| `dashboard-release.spec.ts` | project の header どおりに、新しい dashboard と今の dashboard を出し分けること |
| `dashboard-frame.spec.ts` | dashboard の枠 (header、nav、footer) の link が、document を読み直すか、画面の中で移るか、新しいタブで開くか |
| `dashboard-parity.spec.ts` | 今の dashboard と新しい dashboard の画面が、同じ data で画素も読み上げも同じこと |
| `teams.spec.ts` | チーム一覧、他の事業所のチームが出ないこと (画面と API)、事業所の切り替え、空と失敗の表示、JS が描く前にランディングページを見せないこと |
| `members.spec.ts` | メンバー一覧、別の事業所の人が出ないこと (画面と API)、header からメンバー画面に移ること、招待は taimei-auth を新しいタブで開くこと |

### dashboard の 2 つの実装で流す

dashboard を effect/ui へ移す間 (#756)、dashboard の試験を今の実装 (project `chromium`) と新しい実装 (project `chromium-effect-ui`) の両方で流す。`tests/utils/tags.ts` の `UNMIGRATED_TAGS` に載せた tag の試験は、まだ移していないので、新しい実装では流さない。画面を移したら、その tag を外す。画面の比較も、外した tag の状態から新しい実装との比較に替わる (載せている間は、今の実装どうしを比べる)。

入口は `/api/me` の応答で実装を選ぶので、応答を止めている間の画面は比べられない。失敗の応答を差し込む時は、本文に `releasedFeatures` を入れる。

```bash
bun run e2e 'npx playwright test --project=chromium-effect-ui'
```

## ローカル開発時の動作確認 (e2e と別)

実際にブラウザで認証フローを動かす場合は **dev compose (`docker-compose.yml`)** を使う。詳細は project ルートの `README.md` 参照。
