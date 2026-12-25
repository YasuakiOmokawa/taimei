# ADR-0013: フィーチャーフラグを Cloudflare Flagship に置き、公開中の機能を `GET /api/me` の応答で画面に渡す

- **Status**: Accepted
- **Date**: 2026-12-25
- **References**: #756 (設計)、#763〜#767、taimei-auth の [ADR-0030](https://github.com/taimei-code/taimei-auth/blob/main/docs/adr/0030-feature-flags-by-flagship.md)、[用語](../../GLOSSARY.md#機能の公開)、[操作の手順](../runbook/production.md#フィーチャーフラグ)

## Context

画面の framework の移行 (#756) では、新しい画面を事業所ごとに少しずつ公開し、不具合があれば deploy せずにすぐ戻したい。taimei-auth は同じ目的で Cloudflare Flagship を使っている (ADR-0030)。taimei もそれに揃える。画面への渡し方と本番以外での切り替え方は、同じにしない (下の表)。

## Decision

### 置き場は Flagship にする

- app と Worker の binding は `infra/alchemy.run.ts` で宣言する。flag とルールは dashboard で作り、宣言しない。宣言すると、dashboard での切り替えが定義との差として報告される
- flag の Default は off にし、ルールは「`companyId` が事業所の id のリストのどれか」と「全体に公開 (条件の無いルール)」の 2 つの形に限る。dashboard では全体への公開を、どのルールにも当たらない時の割合を 100 にして作る
- 途中の割合での公開は使わない。どの事業所に公開したかを、運用者が選べないためである
- 評価には事業所の id を `companyId` と `targetingKey` の両方で渡す。Flagship は割合の振り分けに既定で `targetingKey` を使い、値が無いと評価のたびに無作為に振り分ける。誤って途中の割合にしても、同じ事業所の結果は要求ごとに変わらない
- 製品の評価は [`src/feature-flags.ts`](../../src/feature-flags.ts) だけが行い、session の事業所の id を必ず渡す
- 評価できない時は未公開にする。timeout は taimei-auth の 2 秒より短くする。dashboard の起動が必ず `GET /api/me` を待つためである
- 無効にした flag は Default の値に依らず未公開にする。Flagship は無効の flag に Default を返すので、誤って on にしてあると、止めたつもりの機能が公開されたまま残る

### 公開中の機能は `GET /api/me` の応答に載せる

- 応答の `releasedFeatures` が登録した flag ごとの真偽を持つ。画面は flag を評価しない
- dashboard の document は JS を待たずに `/api/me` を取り始めるので、起動の時の要求は増えない
- 事業所を切り替えると SPA は document を読み直すので、切り替えた先の事業所の結果になる

### 本番以外では要求の header で上書きする

- 手元と e2e の入口は要求の header に名前のある flag だけを on にする ([ADR-0010](./0010-non-production-entry-wraps-production-entry.md))。試験の間で状態を共有しないので、並列に流せて、後始末も要らない
- staging は上書きを持たず、staging の Flagship に問う

### 登録した flag だけを使い、取り除く issue を必ず書く

- [`src/feature-flag-registry.ts`](../../src/feature-flag-registry.ts) の 1 行が 1 つの flag で、値は取り除く issue の番号だけである。番号を書かずに flag を足すと型検査で落ちるので、取り除くタスクを先に作ることになる
- 行を消すと、その flag を使う所が型検査で落ち、消し残しが見つかる
- 登録した名前と Flagship の flag の key は同じにする

### 手元の画面では Local Explorer で切り替える

- wrangler の手元の配信は、header の無い要求では手元の置き場の flag に答える。taimei-auth と同じく、wrangler の Local Explorer で作って切り替える (開き方は [README](../../README.md#開発環境))

## taimei-auth の ADR-0030 と違う所

| 観点 | taimei-auth | taimei | 理由 |
|---|---|---|---|
| 画面への渡し方 | 認証を要求しない専用の endpoint | `GET /api/me` の応答 | ログイン前に flag を読む画面が無い。全ての API が認証を通る形を崩さない |
| endpoint を flag で守る `gate` | ある | 無い | 守る endpoint がまだ無い。使う所の無い仕組みは、本番で確かめられない |
| 評価の対象 (全員か、事業所か) の登録 | ある | 無い | 評価にはいつも事業所の id を渡す。全体に公開するかはルールが決める |
| e2e での切り替え | 切り替え用の試験 API と、試験の後の reset | 要求の header | 試験の間で状態を共有しない |

## Considered Options

上の表の taimei-auth の形のほかに、次の案を採らなかった。

- **置き場を Workers KV か DB の表にする**: 条件の評価と、切り替える画面を自分で持つことになる
- **置き場を wrangler の vars か、build の時の定数にする**: 切り替えのたびに deploy が要る
- **公開中の機能を認証つきの専用の endpoint で返す**: 起動のたびに要求と、auth ホストへの session の問い合わせが 1 回ずつ増える
- **Worker が flag を見て document を選ぶ**: document の配信が Worker を通り、Worker への要求が増える
- **本番以外の flag を環境変数で決める**: 要求ごとに変えられず、新旧の画面を 1 つの server で試せない

## Consequences

- flag が隠すのは画面だけである。未公開の機能が使う API も、権限のある利用者は直接呼べる。flag を権限の検査の代わりにしない
- 登録した flag がある間、`GET /api/me` は全ての flag の評価を待つ
- dashboard の key を書き間違えても warning は出ない。flag をまだ作っていない時と区別できないためである
- 切り替えが反映するまで約 1 分かかることがある。Cloudflare の文書は最大 30 秒と書くが、staging では停止に 42〜51 秒かかった (2026-12-25)
- Flagship は open beta で、料金は公表されていない (2026-12 の時点)。無料の範囲で使えなくなったら、この ADR を見直す
