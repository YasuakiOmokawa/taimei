# ADR-0007: SPA が呼ぶ API は Effect HttpApi の契約で書き、Hono の中に載せる

- **Status**: Accepted (2026-10-10、改訂 2026-10-12)。画面のデータ取得と router は [ADR-0012](./0012-web-foldkit.md) と [ADR-0014](./0014-web-effect-ui.md) が定める
- **References**: ADR-0002、ADR-0006、taimei-auth の [ADR-0017](https://github.com/taimei-code/taimei-auth/blob/main/docs/adr/0017-effect-v4-full-adoption.md)

## Context

SPA と API は同じ repo で同時に build して配る。API の書き方は、誰が書いても間違えようがないかで選び、構造と型で止まるものを lint と試験より上に置く。taimei-auth も同じ基準で HttpApi の契約を選んでいて、揃えられるものは揃える。

## Decision

- SPA が呼ぶ `/api/*` の全 endpoint は、契約 (`src/spa-contract.ts`) に path・params・payload・成功・失敗を宣言する。server の handler の型と SPA の client の型は、同じ契約から作る
- 契約は server の module を import しない (型検査が止める。ADR-0012 の core)。SPA が値として import しても、server の code と秘密は入らない
- `web/index.html` が JS を待たずに始める fetch は、画面の path と `/api/<page>` の対応に頼る
- Hono は契約の外側で、CSRF、`/auth` の route、`app.onError` の報告、要求の振り分けを受け持つ
- 予期しない失敗 (DB など) は handler で defect にして本文の無い 500 にする。報告は `src/spa-http-api.ts` の `ErrorReporter` が行い、Service の実行口は報告しない。失敗の class は `cause` を項目に持つので、契約の失敗として宣言すると原因が応答に載る
- session は Hono の route が 1 要求に 1 回だけ確かめ、結果を `Context.Reference` で契約の web handler に渡す。契約の middleware が要求できる service は、layer を組む時にしか満たせないためである。middleware `Authenticated` が結果を失敗か `CurrentSession` にする
- `Authenticated` は全 group を `.add` した後に API 全体へ 1 回掛ける。`middleware()` は呼んだ時点の group にしか掛からないためである。掛け忘れは、cookie の無い要求が全 endpoint で 401 になる試験で止める
- 認証の失敗は `Unauthenticated` (401)・`SessionChanged` (409)・`SessionUnverified` (503) に分ける。503 は auth ホストで session を確かめられなかった時である。401 にまとめると、auth ホストが止まっている間、ログイン済みの利用者をログインの画面へ移し続け、staging の smoke も binding の故障を見分けられない。SPA は文言を出すだけで、自動では再試行しない
- group は Service の実行口ごとに分ける。`teamManagement` は group の middleware `ManagerOnly` が管理者でない人に `NotManager` (403) を返し、endpoint ごとには宣言しない
- 応答の `x-taimei-session` は事業所・利用者・Worker の version を持つ。SPA は document で最初に受けた値を要求に付け、値が変わったら document を読み直す。画面を開いた時と違う session の書き込みは 409 になり、書き込まない
- `effect/http` を import できる file は lint が限る。handler は要求を直に読めず、応答を直に作れない

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| Hono + Effect で route を書き、SPA は Hono の `hc` で呼ぶ | endpoint ごとに失敗を絞れず、認証の 401 が client の型の外になる。入力の検証と応答の encode は lint でしか守れない。SPA の bundle は小さい |

## Consequences

- `HttpApi`・`effect/http`・`ErrorReporter` は `@stability unstable` で、effect の minor の更新で API が変わりうる。`effect` は版を固定して上げ、壊れた所は型検査と試験で見つける
- SPA の bundle は effect の client の分だけ大きい。画面の最初の API は JS を待たずに呼ぶので、応答を待ち始める時刻は遅れない
- Workers Free の CPU が増える。CPU の上限の打ち切りが出たら、Paid にするかこの ADR を改める
- 型の外に残るのは、CPU の打ち切り・network・defect と、書き込みの後にどの cache を古くするかの正しさである
