import { type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { expect, it } from "vitest";
import {
  COMPANIES,
  changesBetween,
  seedWorld,
  withNames,
  worldLinesOf,
} from "@/src/__tests__/world-lines";
import { TEST_DATABASE_URL } from "@/src/services/__tests__/db/global-setup";
import {
  asAppRole,
  asAppRoleInCompany,
  currentCompanySetting,
  dbInRollback,
  type TestDb,
  withCommitCheck,
  withRollback,
  withRollbackDb,
} from "@/src/services/__tests__/db/test-db";
import * as schema from "../drizzle/schema";
import { TeamId } from "../ids";
import { type CompanyRows, withCompanyScope } from "../scoped";

const SEED = `
  A/開発: 設計
  A/開発/u_1: 設計=2
  B/他社: 設計
  B/他社/u_2: 設計=1
`;

type As = "owner" | "app" | "ownerDb" | "A" | "commit";

const COUNTS =
  "select (select count(*)::int from teams) as t, (select count(*)::int from skills) as s, (select count(*)::int from team_assignments) as a, (select count(*)::int from member_skills) as l";

const errorOf = (error: unknown) => {
  const { cause } = error as {
    cause: { code: string; routine: string; message: string };
  };
  const unbumped = /bump していない事業所: ([^。]*)/.exec(cause.message)?.[1];
  return `落ちる ${unbumped ?? `${cause.code} ${cause.routine}`}`;
};

const outcomeOf = async (
  tx: TestDb,
  as: As,
  statements: readonly string[],
  rlsOnly: readonly string[],
) => {
  const ids = new Map<string, string>(Object.entries(COMPANIES));
  await seedWorld(tx, SEED, ids);
  for (const name of rlsOnly) {
    const { rows } = await tx.execute<{ definition: string }>(
      sql`select pg_get_functiondef(${name}::regproc) as definition`,
    );
    const filter = /\b\w+\.company_id = p_company_id\b/g;
    expect(rows[0].definition).toMatch(filter);
    await tx.execute(sql.raw(rows[0].definition.replace(filter, "TRUE")));
  }
  const runAll = async (db: Pick<TestDb, "execute">) => {
    let rows: Record<string, unknown>[] = [];
    for (const statement of statements) {
      const written = statement.replace(
        /\{([^{}"]+)\}/g,
        (_, name: string) => `'${ids.get(name)}'`,
      );
      ({ rows } = await db.execute(sql.raw(written)));
    }
    return rows
      .map((row) =>
        Object.values(row)
          .map((value) =>
            typeof value === "object" ? JSON.stringify(value) : String(value),
          )
          .join(" "),
      )
      .join("\n");
  };
  const roles: Record<As, () => Promise<string>> = {
    owner: () => runAll(tx),
    app: () => asAppRole(tx, runAll),
    ownerDb: () => runAll(dbInRollback),
    A: () => asAppRoleInCompany(tx, COMPANIES.A, runAll),
    commit: () =>
      tx.transaction(async (savepoint) => {
        await withCommitCheck(savepoint, runAll);
        return "commit できる";
      }),
  };
  return withNames(await roles[as]().catch(errorOf), ids);
};

const SCRIPT = `
company_id を持つ表は、どれも RLS が有効で、company_isolation の policy を持つ (policy は、RLS が無効でも残る)
owner
select c.table_name, t.relrowsecurity, p.policyname from information_schema.columns c join pg_class t on t.oid = c.table_name::regclass left join pg_policies p on p.schemaname = c.table_schema and p.tablename = c.table_name where c.table_schema = 'public' and c.column_name = 'company_id' order by 1
=> company_team_list_versions true company_isolation
=> member_skills true company_isolation
=> skills true company_isolation
=> team_assignments true company_isolation
=> teams true company_isolation

company_id の列は、どの表も長さの上限を持たない text
owner
select distinct data_type from information_schema.columns where table_schema = 'public' and column_name = 'company_id'
=> text

server の試験が使う db は RLS の掛かる role で、事業所を設定しないと 0 行
ownerDb
select count(*)::int from teams
=> 0

事業所を設定しないと、アプリの role はどの表の行も見えない
app
${COUNTS}
=> 0 0 0 0

事業所の中では、どの表もその事業所の行だけが見える
A
select *, (select string_agg(distinct company_id, ',') from teams) as c from (${COUNTS}) as counts
=> 1 1 1 1 {A}

他社の行は INSERT できない
A
insert into teams (company_id, name) values ({B}, '新')
=> 落ちる 42501 ExecWithCheckOptions

他社の行は UPDATE できない
A
update teams set name = '書き換え' where company_id = {B} returning 1
=>

他社の行は DELETE できない
A
delete from teams where company_id = {B} returning 1
=>

自社のチームを消すと、スキル・割り当て・記入も消える
A
delete from teams
${COUNTS}
=> 0 0 0 0

他社のチームを指すスキルは、DB が単独で拒む
owner
insert into skills (company_id, team_id, name) values ({B}, {開発}, '新')
=> 落ちる 23503 ri_ReportViolation

他社のチームを指す割り当ては、DB が単独で拒む
owner
insert into team_assignments (company_id, team_id, user_id) values ({B}, {開発}, 'u_2')
=> 落ちる 23503 ri_ReportViolation

ほかのチームのスキルを指す記入は、DB が単独で拒む
owner
insert into teams (id, company_id, name) values ('00000000-0000-4000-8000-000000000001', {A}, '別')
update skills set team_id = '00000000-0000-4000-8000-000000000001' where id = {開発.設計}
=> 落ちる 23503 ri_ReportViolation

他社の company_id で自社のチームとスキルを指す記入は、DB が単独で拒む
owner
update member_skills set company_id = {B} where user_id = 'u_1'
=> 落ちる 23503 ri_ReportViolation

チームに割り当てられていない人の記入は、DB が単独で拒む
owner
insert into member_skills (company_id, team_id, skill_id, user_id, level, wants_to_learn) values ({A}, {開発}, {開発.設計}, 'u_9', 1, false)
=> 落ちる 23503 ri_ReportViolation

0〜3 でないレベルは、DB が単独で拒む
owner
update member_skills set level = 4 where user_id = 'u_1'
=> 落ちる 23514 ExecConstraints

company_ids_with_data() は、事業所を設定しなくても、チームか一覧の版を持つ全事業所の id を、チームのある事業所から先に 1 回ずつ返す
owner
insert into company_team_list_versions (company_id, version) values ({A}, 1), ('0_teamless', 1)
set local role taimei_app
select c from company_ids_with_data() as c where c in ({A}, {B}, '0_teamless')
=> {B}
=> {A}
=> 0_teamless

company_ids_with_data() は、呼ぶ側が作った同じ名前の一時の表を読まない
app
create temp table teams as select 'forged' as company_id
select c from company_ids_with_data() as c where c = 'forged'
=> 

team_matrix は、明示の絞り込みが無くても他社のチームを null にする
app team_matrix team_visible_to
select team_matrix({A}, {他社}, 'u_1', true) is null as other, team_matrix({A}, {開発}, 'u_1', true) is null as own
=> true false

team_matrix と company_team_list は、RLS の掛からない接続でも、他社のチームを返さない
owner
select team_matrix({A}, {他社}, 'u_1', true) is null as other, (select string_agg(t ->> 'name', ' ') from json_array_elements(company_team_list({A}) -> 'teams') as t) as listed
=> true 開発

company_team_list と bump_company_team_list は、明示の絞り込みが無くても自社のチームだけを返す
app company_team_list
select json_array_elements(company_team_list({A}) -> 'teams') ->> 'name' union all select json_array_elements(bump_company_team_list({A}) -> 'teams') ->> 'name'
=> 開発
=> 開発

版の行が無い事業所の一覧は版 0 で、全チームを作成の古い順に、割り当てた人を id の順に並べて返す
A
insert into team_assignments (company_id, team_id, user_id) values ({A}, {開発}, 'u_0')
insert into teams (id, company_id, name, created_at) values ('00000000-0000-4000-8000-000000000001', {A}, '先', '2020-01-01')
select company_team_list({A})
=> {"version":0,"teams":[{"id":"00000000-0000-4000-8000-000000000001","name":"先","assignedUserIds":[]},{"id":"{開発}","name":"開発","assignedUserIds":["u_0","u_1"]}]}

チームの無い事業所の一覧は版 0 と空
owner
select company_team_list('org_none')
=> {"version":0,"teams":[]}

bump_company_team_list は版の行を作って 1 ずつ増やし、同じ transaction で書いたチームを含む一覧を返す
A
select bump_company_team_list({A})
insert into teams (company_id, name) values ({A}, '新')
select bump_company_team_list({A})
select l ->> 'version' as version, json_array_length(l -> 'teams') as teams from company_team_list({A}) as l
=> 2 2

事業所のデータを読む関数は、呼んだ role の権限で動き、事業所を自分で設定する (全事業所を列挙する関数・呼ぶ側が設定する関数・行を読まない trigger を除く)
owner
select proname, prosecdef, position('set_config(''app.company_id'', p_company_id, true)' in pg_get_functiondef(oid)) > 0 from pg_proc where pronamespace = 'public'::regnamespace order by 1
=> bump_company_team_list false true
=> company_ids_with_data true false
=> company_team_list false true
=> mark_team_list_unbumped false false
=> require_team_list_bumped false false
=> team_matrix false true
=> team_visible_to false false

owner の権限で動く関数は、呼ぶ側の一時の表を最後に探す
owner
select proname, proconfig::text from pg_proc where pronamespace = 'public'::regnamespace and prosecdef order by 1
=> company_ids_with_data {"search_path=public, pg_temp"}

管理者の印を受ける関数は、チームが見える範囲を team_visible_to だけで決める
owner
select proname, pg_get_functiondef(oid) like '%team_visible_to(%' as calls, pg_get_functiondef(oid) ~* 'p_is_manager\\s+OR\\y|\\yOR\\s+p_is_manager\\y' as ors from pg_proc where pronamespace = 'public'::regnamespace and proname <> 'team_visible_to' and pg_get_function_arguments(oid) like '%p_is_manager%' order by 1
=> team_matrix true false

teams を INSERT して bump しないと commit できない
commit
insert into teams (company_id, name) values ({A}, '新')
=> 落ちる {A}

teams を UPDATE して bump しないと commit できない
commit
update teams set name = '新' where id = {開発}
=> 落ちる {A}

teams を DELETE して bump しないと commit できない
commit
delete from teams where id = {開発}
=> 落ちる {A}

team_assignments を INSERT して bump しないと commit できない
commit
insert into team_assignments (company_id, team_id, user_id) values ({A}, {開発}, 'u_new')
=> 落ちる {A}

team_assignments を DELETE して bump しないと commit できない
commit
delete from team_assignments where user_id = 'u_1'
=> 落ちる {A}

savepoint の中で書いた事業所も、bump しないと commit できない
commit
savepoint s
insert into teams (company_id, name) values ({A}, '新')
release savepoint s
=> 落ちる {A}

書いた後に bump すれば commit できる
commit
insert into teams (company_id, name) values ({A}, '新')
select bump_company_team_list({A})
=> commit できる

bump の後に書くと commit できない
commit
select bump_company_team_list({A})
insert into teams (company_id, name) values ({A}, '新')
=> 落ちる {A}

書いた事業所と違う事業所を bump しても commit できない
commit
insert into teams (company_id, name) values ({A}, '新')
select bump_company_team_list({B})
=> 落ちる {A}

2 つの事業所を書いて両方を bump すれば commit できる
commit
insert into teams (company_id, name) values ({A}, '新'), ({B}, '新')
select bump_company_team_list({A})
select bump_company_team_list({B})
=> commit できる

skills と member_skills だけの書き込みは、bump せずに commit できる
commit
update skills set name = '新'
update member_skills set level = 3
=> commit できる

該当の行の無い teams の DELETE は、bump せずに commit できる
commit
delete from teams where name = '無いチーム'
=> commit できる
`;

it.each(
  SCRIPT.trim()
    .split("\n\n")
    .map((scene) => {
      const [title, header = "", ...lines] = scene.split("\n");
      const [as, ...rlsOnly] = header.split(" ");
      const statements = lines.filter((line) => !line.startsWith("=>"));
      const rows = lines
        .filter((line) => line.startsWith("=>"))
        .map((line) => line.slice(3))
        .join("\n");
      return [title, as as As, statements, rows, rlsOnly] as const;
    }),
)("%s", (_, as, statements, rows, rlsOnly) =>
  withRollbackDb(async (tx) => {
    expect(await outcomeOf(tx, as, statements, rlsOnly)).toBe(rows);
  }),
);

it("違反の名前で引く schema の定数は、DB の名前付きの unique と FK (FK の参照先の unique を除く) と一致する", () =>
  withRollback(async (tx) => {
    const { rows } = await tx.execute<{ name: string }>(
      sql`select conname as name from pg_constraint where connamespace = 'public'::regnamespace and contype in ('u', 'f') and conname not in ('teams_id_company_id_unique', 'skills_id_team_id_company_id_unique')`,
    );

    expect(rows.map(({ name }) => name).sort()).toEqual(
      [
        schema.MEMBER_SKILLS_ASSIGNMENT_FK,
        schema.MEMBER_SKILLS_SKILL_FK,
        schema.SKILLS_NAME_UNIQUE,
        schema.SKILLS_TEAM_FK,
        schema.TEAM_ASSIGNMENTS_TEAM_FK,
        schema.TEAMS_NAME_UNIQUE,
      ].sort(),
    );
  }));

const { teams } = schema;
const shown = { name: teams.name };
const NAMED_IN_EITHER_COMPANY = sql`${teams.name} = '開発' or ${teams.name} = '他社'`;

it.each<
  [
    operation: string,
    run: (
      rows: CompanyRows,
      teamIdOf: (name: string) => TeamId,
    ) => PromiseLike<unknown>,
    answer: object[],
    changes: string[],
  ]
>([
  ["select", (rows) => rows.select(teams, shown), [{ name: "開発" }], []],
  [
    "selectDistinct",
    (rows) => rows.selectDistinct(teams, shown),
    [{ name: "開発" }],
    [],
  ],
  [
    "insert",
    (rows) => rows.insert(teams, [{ name: "新" }]).returning(shown),
    [{ name: "新" }],
    ["+ A/新:"],
  ],
  [
    "upsert",
    (rows, teamIdOf) =>
      rows
        .upsert(
          teams,
          ["開発", "他社"].map((name) => ({ id: teamIdOf(name), name: "改" })),
          { target: [teams.id], set: { name: "改" } },
        )
        .returning(shown),
    [{ name: "改" }],
    [
      "- A/開発: 設計",
      "- A/開発/u_1: 設計=2",
      "+ A/改: 設計",
      "+ A/改/u_1: 設計=2",
    ],
  ],
  [
    "update",
    (rows) =>
      rows
        .update(teams, { name: "改" }, NAMED_IN_EITHER_COMPANY)
        .returning(shown),
    [{ name: "改" }],
    [
      "- A/開発: 設計",
      "- A/開発/u_1: 設計=2",
      "+ A/改: 設計",
      "+ A/改/u_1: 設計=2",
    ],
  ],
  [
    "delete",
    (rows) => rows.delete(teams, NAMED_IN_EITHER_COMPANY).returning(shown),
    [{ name: "開発" }],
    ["- A/開発: 設計", "- A/開発/u_1: 設計=2"],
  ],
])(
  "scope を開いた事業所の行の %s は、RLS の掛からない接続でも、他社の行を読まず、変えない",
  (_, run, answer, changes) =>
    withRollback(async (tx) => {
      const ids = new Map<string, string>();
      await seedWorld(tx, SEED, ids);
      const before = await worldLinesOf(tx, ids);

      const answered = await withCompanyScope(tx, COMPANIES.A, async (rows) =>
        run(rows, (name) => TeamId.make(ids.get(name) ?? "")),
      );

      expect(answered).toEqual(answer);
      expect(changesBetween(before, await worldLinesOf(tx, ids))).toEqual(
        changes,
      );
    }),
);

it.each<[string, SQL?]>([
  ["withCompanyScope"],
  [
    "team_matrix",
    sql`select team_matrix(${COMPANIES.A}, ${crypto.randomUUID()}, 'u', true)`,
  ],
  ["company_team_list", sql`select company_team_list(${COMPANIES.A})`],
])("%s が設定した事業所は、同じ接続の次の文に残らない", async (_, call) => {
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    await (call
      ? db.execute(call)
      : withCompanyScope(db, COMPANIES.A, async () => {}));
    expect(await currentCompanySetting(db)).toBeFalsy();
  } finally {
    await client.end();
  }
});
