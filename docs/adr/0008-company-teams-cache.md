# ADR-0008: チーム一覧を事業所ごとの Durable Object の SQLite に写し、一覧の読み取りで DB を読まない

- **Status**: Accepted (2026-10-12)
- **References**: ADR-0002、ADR-0005、#591

## Context

`GET /api/teams` (チーム一覧) は `/dashboard` を開くたびに呼ぶ、呼ぶ回数の多い API である。1 回ごとに Postgres の関数を 1 文流していた (DB はシンガポール、Worker は東京で、1 文の往復は約 75〜90ms)。

Durable Object (DO) は 10 秒の無活動で hibernate してメモリの状態を捨てる。storage (SQLite) は hibernate と deploy をまたいで残る。Workers Free は SQLite の storage の DO だけを作れ、stub の呼び出しは 1 日 100,000 回、行の書き込みは削除も含めて 1 日 100,000 行までである。`wrangler deploy` は毎回新しい id の version を作り、Worker は binding `version_metadata` で自分の version の id を読める。

## Decision

- 一覧に要る項目 (チームの id・名前・並び順と、割り当てた人) だけを、事業所ごとの DO (`CompanyTeamListDurableObject`、名前は検証済みの session の事業所 id) の SQLite に写す。星取表とレベルは写さない
- 一覧は JSON で 1 つの行に置き、形は schema (`TeamListSnapshot`) だけが決める。列に分けると、列を足した時に前からある DO の表だけが古い形のまま残り、その DO には一覧を二度と置けなくなる。書き直しで書く行もチームの数によらず 1 行で済む。1 行の上限は 8 MB で、割り当て約 22 万件まで入る
- 一覧の新しさは Postgres の表 `company_team_list_versions` の版で比べる。一覧を変える書き込みは `TeamManagement` と `purgeDeparted` だけで、どちらも書き込みと同じ transaction の中で `bump_company_team_list` を呼び、版を増やして新しい一覧を読む。commit の後、応答の前に、その版で DO の表を書き直す (削除された事業所は下の例外)
- DO に置いた一覧は置いてから 1 時間 (寿命) の間だけ使う。その間は、置いている版より小さい版で書き直さない。置いた Worker の version が違っても版は戻さない。deploy の間に、新しい Worker が少し前に読んだ古い版で、古い Worker が置いた新しい版を上書きしないためである
- 同じ事業所の書き込みは、版の行の lock が版の順に並べる
- `bump_company_team_list` は版を増やす文と一覧を読む文を分ける。1 文にすると、前の書き込みの commit を待つ前の snapshot で一覧を読み、新しい版に古い一覧が付く
- `GET /api/teams` は DO の表を読み、見える範囲 (管理者か、割り当てがあるか) は要求ごとに Worker が判定する。DO が空、置いた Worker の version が違う、寿命が切れた、のどれかの時だけ、`company_team_list` を 1 文読んで DO に置く
- メンバーのレベルの保存は DO を触らない
- 寿命を 1 時間に限るのは、commit の後、DO を書き直す前に Worker が止まると、書き込みの少ない事業所で古い一覧が残り続けるためである。費用は事業所ごとに 1 時間に 1 回の DB の 1 文である
- DO を呼べない時と 1 秒で返らない時は報告し、読み取りは Postgres の値で答え (DO に置きには行かない)、書き込みは結果を変えない。書き直しは 1 秒の中で 1 回だけ試し直し、届かなければ DO の表を消す。commit したか分からない (`DbUnavailable`) 時と、増やした版の一覧を読めない時も消す。DO の中の行が壊れて読めない時は、DO が自分で消す
- 削除された事業所だけは、`purgeDeparted` が行を消す前に DO の表を消す。消せなければ行を残して飛ばし、次の回でやり直す。行を先に消すと、次の回がその事業所を列挙できず、DO に残ったチームの名前と user id を消しに行けない。行を消した後の DO は、書き直さずにもう一度消す
- 削除された事業所の版の行は、消すチームが無くなった次の回で消す。チームと同じ回で消すと、その後に遅れた読み取りが古い一覧を DO に置いた時、次の回がその事業所を列挙できない。定期処理は、チームか版の行がある事業所を `company_ids_with_data()` で列挙し、チームのある事業所から照合する
- `teams`・`team_assignments` を書いた transaction は、書いた事業所ごとに、書いた後に `bump_company_team_list` を呼ばないと commit できない (`drizzle/0017_team_list_bumped_per_company.sql` の trigger)。アプリの外から書く e2e の seed と手作業の SQL も同じである

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| DO のメモリに置く | 寿命を何秒にしても、10 秒の hibernate で消える |
| 全チームの星取表を置き、書き込みのたびに消す | 一覧の画面は名前だけを使う。いちばん多い書き込み (レベルの保存) のたびに消えるので、ほとんど当たらない |
| 書き込みを全て DO に通して 1 本ずつ並べる | DO の中の明示の mutex と、書き込みの全 method の書き換えが要る |
| 手作業の SQL の後に DO を消す endpoint を作る | 認証の付いた新しい endpoint (秘密・CSRF・試験) が要る |

## Consequences

- 管理者の書き込みは transaction の中の 1 文と DO への 1 回の書き直しの分だけ遅くなる。一覧を変えないスキルの追加と削除も同じだけ遅くなる (実行口の単位で決めるので、書き分けの漏れが起きない)
- 次の場合に限り、最長 1 時間、古い一覧が見えうる: 書き直しも消すのも届かなかった時、commit の後に Worker が止まった時、DO の storage が消えた直後に古い版の書き込みが届いた時
- 手作業の SQL と DB の復元の後は、Deploy を流し直して Worker の version を変えるまで古い一覧が出る (手順は [本番の runbook](../runbook/production.md#日々の変更))。チームの画面 (星取表) は毎回 DB が見える範囲を判定するので、外されたメンバーは開けない
- DB を backup から戻して Deploy を流し直した後は、DO の版が DB より大きい間、寿命が切れるまで毎回 DB を読む (古い一覧は出ない)
- 当たる割合と Free の枠の消費は、本番で見る
