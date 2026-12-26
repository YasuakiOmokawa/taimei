# ADR-0011: staging は taimei-auth の ADR-0022 に従って alchemy v2 で宣言し、100% に出して確かめてから本番に進む

- **Status**: Accepted (2026-11-01)
- **References**: #647、#648、ADR-0005、ADR-0010、taimei-auth の ADR-0022 と `docs/runbook/staging.md`、[staging の runbook](../runbook/staging.md)、[本番の runbook](../runbook/production.md)

## Context

taimei-auth は staging を本番と別の Cloudflare アカウントと Neon project に置き、alchemy v2 で宣言する (ADR-0022)。consumer の taimei も同じ道具とアカウントに従う。taimei-auth は本番の新しい version に要求の 0% だけを割り当てて確かめ、通ったら 100% にする (0% の gate)。taimei はこの gate を持たない。

## Decision

- 道具・版・アカウント・Access・Neon の分け方・Hyperdrive を人が作ること・secret の値を IaC に通さないことは、taimei-auth の ADR-0022 に従う。state の置き場は Worker `alchemy-state-store-taimei` である
- staging と本番を同じ定義 (`infra/alchemy.run.ts`) で出す。定義は stage の名前で分岐せず、差は `infra/stages.ts` の表の値で表す。名前のほかに違うのは、入口 (本番以外の入口か本番の入口か)、公開の形 (Access つきの workers.dev か custom domain か)、secret の有無である
- `compatibility_date`・`compatibility_flags`・assets の配り方・DO の binding・cron と、本番の Worker の名前・入口・domain・auth の Worker の名前・vars は `wrangler.jsonc` から読み、値を写さない。Hyperdrive は定義が名前で引くので、名前だけを表に書く
- main への push は staging に 100% で出し、smoke が通った時だけ本番の job に進む (`deploy.yml` の `needs: staging`)。本番も 100% で出す
- smoke (`scripts/staging-smoke.sh`) は、staging の入口だけが付ける header の version が、出した version になるまで待つ。本番の code に version を返す endpoint を足さない
- smoke は 3 つの経路を確かめる: session でない Cookie を付けた `/api/teams` が 401 になる (auth ホストへの binding)、登録できない名前の flag が `FLAG_NOT_FOUND` を返す (Flagship の binding)、`/auth` が auth ホストへ redirect する。Access の token の無い要求が止まることも見る
- staging の入口 `testing/staging-worker.ts` は、本番以外の DB であることを示す表 (`non_production_database`) が DB に無ければ、応答も定期処理もしない。staging の job も migrate の前に同じ表を確かめる
- staging は secret を持たず、Sentry に送らない。本番の secret は `wrangler secret put` で入れた `secret_text` である。gate の無い deploy は `secret_text` を引き継ぎ、値を回すと新しい version がすぐ出る
- `IaC drift` の workflow が毎日と手動で、本番の Worker の binding と設定を表と比べ、`alchemy plan` と `alchemy drift` の差を見る

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| taimei-auth と同じ 0% の gate | 本番の code に version を返す endpoint が要り、DO の変更だけ別の workflow に回す判断も要る。壊れた version が本番に進まないことは 100% と `needs` で守れる |
| 本番の secret を Secrets Store に移す | taimei-auth の同名の secret と名前を分け、`src/` で secret を解く経路が要る |
| 定数を定義に写し、等値の試験で止める | 写しが無ければ、ずれる場所が無い |
| Worker で `non_production_database` を確かめるのを省く | Hyperdrive は人が作るので、接続先の取り違えを止めるものが無くなる |

## Consequences

- smoke が落ちた version は staging に 100% で残る。staging は直す deploy で戻し、その間は本番に出せない
- staging の auth ホストか Flagship が答えない間も、本番に出せない。直るまで待ち、`Deploy` の失敗した job を re-run する
- 本番に 0% の gate を足す時は、secret の置き場を決め直す。`version: { traffic: 0 }` の upload は `secret_text` を落とすためである
- staging に本物の個人の情報は置かない
- staging は taimei-auth の staging と同じ Free のアカウントの枠を使い、本番の枠は使わない
