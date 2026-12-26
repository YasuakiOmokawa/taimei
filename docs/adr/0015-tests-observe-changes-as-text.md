# ADR-0015: 試験は、操作 1 つで外から見えた変化を、1 つの文として比べる

- **Status**: Accepted (2026-12-26)

## Context

同じ規則を何段も重ねて試験していて、試験の行数が本番の code の 3 倍を超えていた。要素や内部の状態を 1 つずつ確かめる形は、書いた所しか見ず、内部の形を変えると落ちる。

## Decision

- 画面: application を偽の HTTP の上で動かし、画面を Markdown の行として読む。操作の前後で変わった行と、外へ出た要求・確認の dialog・document を離れる動きを、1 つの文で比べる。画面を移った時は差分でなく `main` の全文を書く。道具は `web/src/app/__tests__/dashboard.ts` と `web/src/shared/__tests__/screen.ts` で、内部の Model は渡さない
- server: DB の中身を行で書き、要求 1 行に対する応答・流した SQL の数・DB の変化・報告を 1 つの文で比べる。DB は本物で、role は `taimei_app` にする。道具は `src/__tests__/world.ts` で、superuser の接続を渡さない
- 全 endpoint に掛かる決まり (認証・CSRF・管理者だけ) は、契約を回す試験 1 本ずつで見る。RLS・DB の関数・commit の検査・migration は、DB に直に流して見る
- e2e には、browser でしか見えないもの、auth ホスト・Worker・DB をつないだ時だけ起きるもの、画面ごとの主な流れ 1 本を置く

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| effect/ui の文書が勧める Story と Scene (内部の Model と描いた木を見る) | 内部の形を変えると落ち、利用者に見える結果でないものを見る |
| 要素ごとに locator で確かめる (taimei-auth の形) | 見ていない変化に気づかない。taimei の画面は小さく、差分の文が 1 画面に収まる |
| 画面の HTML を丸ごと snapshot にする | class の変更で落ち、読めない |

## Consequences

- 見るつもりの無かった変化も文に出る。内部の形を変えても落ちない
- class と色の変化は試験に出ない
- 画面の文言を変えると、その文言が出る試験を全部直す
