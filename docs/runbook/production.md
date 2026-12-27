# 本番の手作業と IaC の外に残るもの

本番の資源は `infra/alchemy.run.ts` の stage `production` で宣言する。どの値を `wrangler.jsonc` と `infra/stages.ts` のどちらに書くかと、判断の理由は [ADR-0011](../adr/0011-staging-follows-taimei-auth.md) と、それが従う taimei-auth の ADR-0022 にある。

## 前提

- 本番のアカウントの token の権限: Workers Scripts Edit、Secrets Store Edit (alchemy の state の置き場が鍵と token を置く)、Workers Routes Edit (custom domain)、Flagship Edit、Zone Read、Hyperdrive Read、Account Settings Read。Environment `Production` の `CLOUDFLARE_API_TOKEN` もこの権限にする
- 手元で本番の token を使う時は、短い期限の token を作り、終わったら消す。手元の `ALCHEMY_HOME` は一時 dir にし、終わったら消す (state の置き場の token が cache される)
- 0 ドルで作れない資源や課金の表示が出たら、そこで止め、費用と代わりの案を issue に書いて判断を仰ぐ

## フィーチャーフラグ

Flagship の app (`taimei`) と Worker の binding (`FLAGS`) は alchemy が作る。flag とルールは dashboard で作り、定義には書かない。判断の理由は [ADR-0013](../adr/0013-feature-flags-by-flagship.md) にある。staging だけの違いは [staging の runbook](./staging.md#8-フィーチャーフラグ) にある。

### flag を作る

1. [`src/feature-flag-registry.ts`](../../src/feature-flag-registry.ts) に flag の行がある version を deploy する
2. dashboard の Flagship で app `taimei` を開き、次の形の flag を作る。「Enable flag」は初めから on なので off にし、公開するまでは無効のままにする

| 項目 | 値 |
|---|---|
| key | registry の名前と同じ |
| 型 | boolean |
| Variants | `on` (true) と `off` (false) |
| Default | `off` |

作った後の変更は、有効と無効の切り替えも含めて、右上の「Save」を押すまで反映しない。

### 事業所に公開する

1. 事業所の id を調べる。本番の Neon の SQL Editor で、owner の role のまま次の SQL を流し、チームの名前の並びで事業所を見分ける。`taimei_app` では 0 行になる

   ```sql
   select company_id, string_agg(name, ' / ' order by name) from teams group by company_id;
   ```

2. flag の「Targeting rules」に、`companyId` が `In` で調べた id のリスト、Serve が `on` のルールを作る。公開する事業所を増やす時は、このルールのリストに id を足す
3. flag を有効にして「Save」を押し、公開した事業所で[反映を確かめる](#反映を確かめる)

### 全体に公開する

1. 「Targeting rules」の最後の行「Everyone else」の Serve を「a percentage split」にし、`on` を 100、`off` を 0 にする。初めは 50 ずつである。この欄では `on` を直接選べない。Variants の Default は `off` のままにする
2. flag を有効にして「Save」を押し、ルールのリストに無い事業所で[反映を確かめる](#反映を確かめる)

割合は 100 と 0 のほかにしない。途中の割合にすると、どの事業所に公開したかを選べない。少しずつ公開する時は、事業所のリストを増やす。

### 止める

- **全ての事業所で止める**: flag を無効にする。スイッチの表示は「Save」を押す前から「Disabled」に変わるので、押し忘れると公開が続く。ルールは残るので、有効にすれば元の公開に戻る
- **1 つの事業所だけ止める**: ルールのリストからその事業所の id を外す。全体に公開している間は、事業所ごとには止められない
- **全体への公開だけをやめる**: 「Everyone else」の Serve を `off (default)` に戻す。ルールのリストの事業所には公開したままになる

どれも「Save」を押し、止めた事業所で[反映を確かめる](#反映を確かめる)。

### 反映を確かめる

「Save」を押してから約 1 分待ち、その事業所の利用者でログインして `https://app.taimei-code.com/api/me` を開く。`releasedFeatures` の flag の値は、公開なら `true`、停止なら `false` になる。開いたままの画面には読み直すまで反映しないものがある。

公開したのに `false` のままなら、次の順に見る。

1. flag が有効で、「Save」を押してあるか
2. flag の key が registry の名前と同じか。違っていても warning は出ない
3. ルールの属性が `companyId` で、id がその利用者の今の事業所の id か
4. Workers Logs に `feature-flags: evaluation failed` が出ていないか。評価の失敗と timeout も `false` になる

### 取り除く

全体に公開して落ち着いたら取り除く。

1. registry の行と、型検査が指す使用箇所を消す PR を merge し、Deploy が通ることを確かめる
2. 前の version へ戻す必要が無くなってから、本番と staging の dashboard で flag を消す。先に消すと、前の version に戻した時に機能が未公開になる

### 定義から消す時

app を定義から消しても、alchemy は app を消さない。flag とルールも dashboard に残る。同じ名前の app を定義に戻すと、alchemy は残っている app を使う。app が要らなくなったら、dashboard で消す。

## 日々の変更

- 資源と binding の変更は `infra/` か `wrangler.jsonc` を変える PR で行い、main の push の Deploy が staging、本番の順に 100% で出す。Durable Object の追加・改名・削除も同じ経路で出る。DO の binding を `wrangler.jsonc` から消すと、データごと namespace が消える
- migration は新しい Worker を出す前に本番に当たる。今動いている Worker と両立する形にする (列は nullable か既定値つきで足し、NOT NULL 化と列の削除は、その列を使わない version を出した後の PR にする)
- `wrangler deploy` と `wrangler versions upload` を本番に使わない。定義を通らない version ができ、alchemy の所有の印が外れうる
- `alchemy destroy --stage production` を使わない。DO のデータごと消える
- secret の値は `bunx wrangler secret put <名前> --name taimei` で変える。新しい version がすぐ出るので、古い値を持つ isolate は残らない
- secret を `Env` と `infra/stages.ts` の表から消す PR は、本番のコードがその secret を読まなくなってから merge する。alchemy の deploy は `wrangler secret put` で入れた secret を消さないので、merge 後の Deploy の最後の step と `IaC drift` は `<名前> (secret_text) is live but not declared` で落ちる。本番の token で `bunx wrangler secret delete <名前> --name taimei` を流し、`bun infra/check-worker.ts production` が通るのを確かめる (Deploy の job の re-run でもよい)
- auth の binding の `entrypoint` (`wrangler.jsonc`) を足すか変える PR は、auth ホストの staging と本番がその名前を export する version になってから merge する。auth ホストに無い名前を指すと `/api` は 503 `SessionUnverified` になる。staging の smoke が確かめるのは staging の auth ホストだけで、staging の auth ホストに名前が無ければ smoke が落ちて本番に進まない。本番の auth ホストにだけ名前が無い時は smoke が通り、本番の `/api` が全て 503 になる。本番の auth ホストを守るのはこの merge の順だけである
- `wrangler rollback` で戻した後は、次の main の push の deploy で定義に戻るまで `IaC drift` が差を報告する
- `IaC drift` が落ちたら、出力の差を見て、定義に戻すか定義を直す PR を出す。dashboard で足した var と `wrangler secret put` で足した secret は binding の比較だけが拾い、alchemy の deploy では消えないので dashboard で消す。外れた custom domain は `alchemy drift` が拾い、alchemy の deploy で付け直る (taimei-auth の ADR-0022 の R6)
- 手作業の SQL で `teams`・`team_assignments` を書く時は、書いた事業所ごとに、同じ transaction で `select bump_company_team_list('<事業所の id>')` を呼んでから commit する。呼んでいない事業所があると、commit がその id を挙げて落ちる
- 手作業の SQL の後と、DB を backup から戻した後 (一覧の版が過去に戻る) は、GitHub Actions の Deploy を流し直す。流し直すまで、事業所の Durable Object に古いチームの一覧が残る (ADR-0008)
- Hyperdrive を作り直す時、`wrangler hyperdrive create` の最後の「Would you like Wrangler to add it on your behalf?」に no と答える。yes にすると `wrangler.jsonc` の Hyperdrive の id が書き換わる

## IaC の外に残るもの

| もの | 理由 |
|---|---|
| secret の値 (`SENTRY_DSN`、`secret_text`) | 値を定義・state・CI に通さない |
| Hyperdrive `taimei` | 接続の password を state に入れない。定義は名前で引く |
| Neon の project・DB・role `taimei_app` | project を作れる key は本番の DB にも届くので CI に置かない |
| zone `taimei-code.com` の custom domain 以外の DNS | Worker の資源ではなく、taimei-auth と共有している |
| Flagship の flag とルール | dashboard で切り替える ([ADR-0013](../adr/0013-feature-flags-by-flagship.md)) |
| GitHub の Environment と Cloudflare の token | token を作る権限を CI に渡さない |
| GitHub の「Automatically delete head branches」(有効) | repo の設定は alchemy の定義の対象でない。無効にして `--delete-branch` で merge すると、その branch に向けた PR が閉じて開き直せない。有効なら PR の向き先が merge 先に変わる |
| `wrangler.jsonc` | local の開発 (`wrangler dev`) と bundle の build に使い、定義が本番の値を読む出どころでもある |
| alchemy の state の置き場 (Worker `alchemy-state-store-taimei` と、Secrets Store の鍵と token) | 最初の deploy が作る。消すと state を失う |
