# ADR-0012: 画面を 2 つの application に分け、domain の境界を型にする

- **Status**: Accepted (2026-11-14)。当初の画面の framework (Foldkit) は [ADR-0014](./0014-web-effect-ui.md) が effect/ui に置き換えた
- **References**: ADR-0006、ADR-0007、taimei-auth の [ADR-0025](https://github.com/taimei-code/taimei-auth/blob/main/docs/adr/0025-web-domain-project-references.md)

## Context

公開ページ (`/`・`/privacy`) の読み手に dashboard の code は要らない。画面の domain どうしの意図しない依存は、review でなく型検査で止めたい。taimei は taimei-auth と揃えられるものは揃える。

## Decision

### application を 2 つに分ける

- application `public` は `/`・`/privacy`・知らない path を受け、application `dashboard` は `/dashboard` の下を受ける
- 入口 (`web/src/main.ts`) が path で 1 つだけを dynamic import して起動する。公開ページは dashboard の JS を読まない
- 自分の route へは画面の中で移り、ほかは document を読み直す
- prerender していない path では、`web/index.html` の script が `#root` を空にする。JS が描くまでに `/` の本文は見えない

### cache の持ち方

- dashboard の cache は application `dashboard` の Model に持ち、browser には永続しない。対象は自分・チームの一覧・チームごとの画面・メンバーの一覧である
- route に入る時、値が無ければ取得を待ち、在れば先に出して裏で取り直す
- 更新は何を変えたか (`web/src/dashboard/mutation.ts` の `Changed`) を省けない型で返し、application がそれを cache に反映する
  - 中身を書き換えたチームの画面は今の値を残したまま取り直す
  - チームの一覧と削除したチームは古くする。古くした cache は次に入る時に前の値を出さず、取り直しを待つ。それまでは、後から届いた更新の結果でも取り直さない
  - チームへの更新 (自分のレベルの保存を除く) が成功した時に一覧を見ていれば、一覧は古くせず、今の値を残したまますぐ取り直す
  - 自分のレベルは cache を書き換え、取り直さない
- チームへの更新が失敗したら、失敗の種類によらず、そのチームの画面は今の値を残したまま取り直す。ほかの人が消したスキルが画面に残ると、保存が何度でも失敗するためである
- 取得の Command は要求の番号を結果に載せる。cache の番号と違う応答は捨て、後から始めた取得の値を残す
- link に hover すると、値が無い時だけ先読みする。先読みした値は、次に入る 1 回は取り直さない
- `web/index.html` が JS を待たずに始めた fetch は、client が GET の同じ path に 1 回だけ使う
- focus と再接続での取り直しと、失敗した読み取りの再試行はしない

### domain の境界

- 型検査 (`scripts/typecheck.sh`) が、`web/src/` の dir ごとの project を `scripts/web-domain-projects.ts` で作り、`tsc -b` で build する。domain の dir を足すだけで境界がかかり、参照していない project の file を import すると TS6307 で落ちる
- `app` は domain (`landing`・`privacy`・`dashboard`) を、domain は `shared` を、`shared` は core を参照できる。逆向きの参照と、domain どうしの参照は落ちる。domain の page を参照できるのは `app` だけである。参照の一覧は `scripts/web-domain-projects.ts` が持つ
- core (`web/domain-projects/core.json`) の `files` には、契約 (`src/spa-contract.ts`)、契約が使う値の file、画面と Worker の両方が使う path (`src/auth-paths.ts`) だけを並べる

## Consequences

- TS6307 が出たら、意図しない依存 (別の domain や、`shared` から domain) なら import を直す。file を project の `include` や `files` に足して通さない。新しい依存を意図するなら `scripts/web-domain-projects.ts` で参照を足す
- 契約が server の module を import しても TS6307 で落ちる。契約が使う値の file か、画面と Worker の両方が使う値の file を足した時だけ、core の `files` に足す
- 参照される project は declaration を出す。export する推論の型を declaration に書けない時 (TS2742 など)、`-p web` は通り `tsc -b` だけが落ちる。export の型を書いて直す
