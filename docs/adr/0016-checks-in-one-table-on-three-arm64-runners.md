# ADR-0016: 検査を 1 つの表に書き、GitHub の arm64 の runner 3 台で流す

- **Status**: Accepted (2026-12-26)
- **References**: #835 (設計の正本)、#833 (比べた実験)、ADR-0009、ADR-0015

## Context

PR の検査の待ち時間は、115 commit で p50 226 秒、p99 306 秒だった。108 回は e2e が最後に終わり、その時間の大半は Docker の image の build と取得と停止だった。検査の一覧は package.json の script と 3 つの workflow に分かれ、手元の `bun run check` は CI より少ない検査を流していた。

待ち時間の p99 を 61.2 秒 (5 分の 1) 以下にする。runner は GitHub が用意するものに限る。

## Decision

- 検査は `scripts/checks.ts` の表に書く。検査には CI の job (`lint`・`test`・`e2e`) を必ず付ける。`bun run check` は表の全部を、CI は `--job` で 1 つの job の検査を流す
- CI は 1 つの workflow (`ci.yml`) の matrix で、job ごとに arm64 の runner 1 台を使う。job の名前は branch 保護の必須の検査と同じにする
- runner の label は版まで固定する (`ubuntu-26.04-arm`)。`deploy.yml` と `iac-drift.yml` も同じ版の OS を使う (`infra/__tests__/deploy-workflow.test.ts` が見る)。PostgreSQL と Node.js は runner の image に入っているものを使う。Node.js の major が `engines.node` と違えば止まる
- bun の版は `package.json` の `packageManager` だけに書く
- 止まった通信は待たずに切り、install と browser の取得は 1 回だけやり直す
- main への push でも流す

## Considered Options

p99 が 61.2 秒以下なら合格とし、合格した中から、準備を自分で書く場所が最も少ないものを選んだ。A のほかの値は 2026-12-26 の実験で測った。採用した workflow は、PostgreSQL を依存の install の後に起こす点だけが実験の E と違い、数秒遅い。merge の後の値は #835 にある。

| 構成 | p50 / p99 (秒) | 回数 | 採らなかった理由 |
|---|---|---|---|
| E. arm64 の 3 台 (採用) | 34 / 43 | 100 | |
| F. E の準備を自前の shell で重ねる | 31 / 37 | 100 | 準備の順序と失敗の扱いを自分で書くことになる。E が線を超えたら替える |
| G. arm64 の 1 台に全部 | 46 / 58 | 42 | 線まで 3 秒しか無い |
| D. x64 の 3 台 | 41 / 55 | 32 | runner ごとに CPU が違い、時間がばらつく |
| H. E の DB を PostgreSQL の container にする | 44 / 56 | 30 | container の取得と起動が加わる |
| A. 3 つの workflow と Docker の e2e (以前) | 226 / 306 | 115 | 合格しない |

## Consequences

- CI の PostgreSQL の major は `docker-compose.yml` から読む。runner の image にその major が無くなると、CI は PostgreSQL の起動で止まる
- 検査を足すと、CI のどの job で流れるかを必ず選ぶ。job を足す時は、workflow の matrix と branch 保護にも足す (matrix との一致は `infra/__tests__/deploy-workflow.test.ts` が見る)
- 待ち時間は `bun scripts/ci-wait.ts <owner/repo> <run の id>…` で測る。1 つの run を流し直せるのは 50 回までで、超えると最後の記録が消える
