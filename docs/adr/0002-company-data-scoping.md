# ADR-0002: taimei 本体ドメインデータの company_id scoping

- **Status**: Accepted (2026-05-26)。[ADR-0005](./0005-row-level-security.md) が RLS を足した

## Context

taimei は全ての事業所のデータを 1 つの DB に置く。事業所の条件を 1 か所でも付け忘れるか、呼ぶ側が渡した事業所 id を信じると、他社のデータを読み書きできる。事業所・membership・role は taimei-auth (auth ホスト) が持つ ([ADR-0004](./0004-company-unit-skill-matrix.md))。

## Decision

### 列と主キー

- 事業所のデータの表はどれも `company_id` の列を持つ (`db/drizzle/schema.ts`)
- チームとスキルの id は UUID の単一の主キーにする。行を指す主キーに `company_id` を入れない。事業所ごとに 1 行だけ持つ `company_team_list_versions` は、`company_id` が主キーである
- 事業所をまたぐ参照は、`company_id` を含む複合の外部キーが拒む
- `company_id` は auth ホストの事業所への論理参照で、別の DB なので外部キーは張らない。列の長さは決めない。id の形は taimei-auth の SDK (`@taimei-code/auth-client`) の `CompanyId` が決める

### 事業所 id の出どころ

- 要求ごとに確かめた session の `currentCompany` から取る (`src/auth.ts`)。handler と画面は渡さない
- Service の実行口 (`src/services/index.ts`) は、行の操作と DB の関数を session の事業所に結び付けて渡す。Service は事業所 id を受け取らないので、取り違えようがない
- 事業所 id か、id を持つ一覧を引数で受ける `withCompanyScope`・`writeInCompanyScope`・`writeTeamList`・`deleteCompanyTeams` を使うのは、実行口の側と定期処理 (`src/lib/purge-departed.ts`) だけにする。定期処理は session を持たないので、DB の関数 `company_ids_with_data()` で事業所を読む
- 事業所 id を session と DB の外で作る書き方は lint (`lint/oxlint-plugin.mts`) が止める。DB の接続を作る `db/request-db` を import できる file も lint が限る

### 絞り込みと応答

- TypeScript の query は、`withCompanyScope` (`db/scoped.ts`) が渡す行の操作だけで書く。絞り込みと事業所 id は、操作が中で付ける。Service にも handler にも、事業所に結び付いていない接続は渡さない
- DB の関数は引数の事業所 id で絞る。TypeScript の query も DB の関数も、RLS と二重に守る (ADR-0005)
- 他社の資源は 403 でなく 404 にする。資源があることを知らせないためである
- 認可 (role) は事業所の絞り込みと別の層にする。行の操作に結び付けるのは事業所だけで、利用者と role は `AuthorizationContext` が持つ

## Considered Options

| 案 | 採らなかった理由 |
|---|---|
| RLS だけで分ける | 接続する role か設定を誤ると policy が効かず、守りが無くなる |
| 事業所 id を Service の引数で渡す | 呼ぶ側が値を選べるので、取り違えや細工した要求が他社への access になる |
| `company_id` を複合の主キーに入れる | id は UUID で一意である。join と URL が複雑になるだけである |

## Consequences

- 絞り込みの付け忘れと書き直しは型エラーになる。行の操作と DB の関数が本当に絞るかは、RLS の掛からない接続の試験で見る。RLS の掛かる接続では、付け忘れても結果が変わらず、気づけない
- auth ホストで事業所を消しても taimei の行は残るので、定期処理が消す
