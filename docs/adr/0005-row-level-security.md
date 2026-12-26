# ADR-0005: 事業所の分離を RLS でも強制し、アプリは RLS を bypass しない role で接続する

- **Status**: Accepted (2026-10-06)
- **References**: [ADR-0002](./0002-company-data-scoping.md) (事業所ごとのデータの分離)、[ADR-0004](./0004-company-unit-skill-matrix.md) (他人の個人情報を預かる)

## Context

taimei は事業所ごとのデータを `companyFilter` などの条件で絞っている (ADR-0002)。条件の付け忘れは型で防げず、レビューと試験で見つけるしかない。星取表のレベルは他人の個人情報で、はじめから全事業所が使える。

Neon の既定の role (project の作成時の owner と、console・CLI・API で作った role) は RLS を bypass する。PostgreSQL の superuser と BYPASSRLS の role は、FORCE ROW LEVEL SECURITY を付けた表でも policy を通らない。アプリが既定の role で接続する限り、policy は何も止めない。

## Decision

- 事業所のデータの表はどれも RLS を有効にし、policy `company_isolation` を `company_id = current_setting('app.company_id', true)` で USING と WITH CHECK に置く。設定の無い接続では、どの行も一致しない
- 書き込みの実行口 (`runTeamService`・`runTeamManagement`) は要求の本体を transaction で包み、先頭で `set_config('app.company_id', <session の事業所>, true)` を流す (`db/scoped.ts` の `withCompanyScope`)。第 3 引数の true で、値は transaction の中だけに効き、pool の接続に残らない。transaction を開けない時は reject せず `DbUnavailable` の失敗を返す
- 画面の読み取り (`runTeamReads`) は transaction を開かず、事業所を自分で設定する DB の関数を 1 文で呼ぶ
- 書き込みの Service は、実行口が要求ごとに transaction の `Db` で作る。transaction を開かない実行口の本体が `Db` を要求すると、型エラーになる
- FORCE ROW LEVEL SECURITY は付けない。table owner は policy を通らず、migration と FK の CASCADE がそのまま動く
- アプリは Worker から Hyperdrive 越しに、BYPASSRLS の無い role `taimei_app` で接続する。migration は、`deploy.yml` が deploy の前に owner の接続文字列で当てる
- `companyFilter` は残す。RLS は付け忘れを DB で止める二重の守りで、アプリの絞り込みを置き換えない
- 全事業所を読む処理は owner の権限で動く DB の関数に限り、返す値を事業所の id だけに絞る (`company_ids_with_teams()`)
- `taimei_app` は SQL で作る (console で作ると RLS を bypass する role になる)。GRANT は `db/local-app-role.sql` と同じにする。流す SQL と確かめ方は [staging の runbook](../runbook/staging.md) にある
- policy は DB の試験が、BYPASSRLS の無い role の接続で確かめる。試験が動かすアプリの code・e2e・`qa:serve` も `taimei_app` で接続する。superuser の接続では policy を観測できない

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| アプリの絞り込みだけを続ける | 付け忘れを型で防げず、漏れた後に気づく形になる |
| FORCE を付けて owner でも policy を通す | Neon の owner は BYPASSRLS を持つので、アプリの接続は縛れない。migration と CASCADE を policy の下に置く手間だけが増える |
| RLS を bypass する接続文字列をアプリに置き、全事業所を読む | その資格情報がアプリに入り、守りの意味が薄れる |

## Consequences

- 新しい表を足す時は、`company_id` と policy を同じ migration に入れる。`ALTER DEFAULT PRIVILEGES` で `taimei_app` の権限は自動で付く
- 関数の EXECUTE は PostgreSQL の既定で PUBLIC にあるので、`taimei_app` に GRANT しない
- 割り当て (`TeamManagement.assign`) は、相手が事業所のメンバーかを session の答えのメンバー一覧で確かめる。transaction の中で auth ホストを待たない
