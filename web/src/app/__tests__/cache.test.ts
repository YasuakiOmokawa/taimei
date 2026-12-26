import {
  BROKEN,
  HELD,
  it,
  itOpening,
  MEMBERS,
  refused,
  TEAM_A,
  TEAMS,
  team,
  teams,
} from "./dashboard";

const LIST = "GET /api/teams";
const DETAIL = "GET /api/teams/A";

it(
  "前に見た画面へ戻ると、前の値を先に出し、裏で 1 回だけ取り直して替える",
  TEAMS,
  function* (d) {
    yield* d.go(MEMBERS);
    d.on(LIST, HELD);
    yield* d.go(TEAMS);
    d.shows(`
      → GET /api/me
      → GET /api/members
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=（チーム名） ‹チームを作る›
      - [開発](/dashboard/teams/A)
      - [営業](/dashboard/teams/B)
    `);
    yield* d.go(MEMBERS);
    yield* d.go(TEAMS);
    d.sees(`
      → GET /api/me
      → GET /api/members
      → GET /api/me
    `);
    yield* d.answer(LIST, teams({ A: "変わった名前" }));
    d.sees(`
      - - [開発](/dashboard/teams/A)
      - - [営業](/dashboard/teams/B)
      + - [変わった名前](/dashboard/teams/A)
    `);
  },
);

it(
  "裏の取り直しが失敗しても前の値を出し続け、次に入る時にもう一度取り直す",
  TEAMS,
  function* (d) {
    yield* d.go(MEMBERS);
    d.on(LIST, BROKEN);
    yield* d.go(TEAMS);
    yield* d.go(MEMBERS);
    yield* d.go(TEAMS);
    d.sees(`
      → GET /api/me
      → GET /api/members
      → GET /api/me
      → GET /api/teams
      → GET /api/me
      → GET /api/members
      → GET /api/me
      → GET /api/teams
    `);
  },
);

itOpening(
  "値の無い取得が失敗した画面へもう一度入ると、取り直して出す",
  [TEAMS, { [LIST]: BROKEN }],
  function* (d) {
    yield* d.go(MEMBERS);
    d.on(LIST, teams({ A: "開発" }));
    yield* d.go(TEAMS);
    d.shows(`
      → GET /api/me
      → GET /api/teams
      → GET /api/me
      → GET /api/members
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=（チーム名） ‹チームを作る›
      - [開発](/dashboard/teams/A)
    `);
  },
);

it(
  "古くした後に始めた取得より前の応答は、後から届いても捨てる",
  [TEAMS, { "PATCH /api/teams/A": {} }],
  function* (d) {
    yield* d.go(TEAM_A);
    d.on(LIST, HELD);
    yield* d.go(TEAMS);
    yield* d.go(TEAM_A);
    yield* d.type("チーム名", "新");
    yield* d.press("名前を変える");
    yield* d.go(TEAMS);
    d.look();
    d.shows(`
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      … 読み込み中…
    `);
    yield* d.answer(LIST, teams({ A: "新" }), 1);
    d.sees(`
      - … 読み込み中…
      + チーム名*=（チーム名） ‹チームを作る›
      + - [新](/dashboard/teams/A)
    `);
    yield* d.answer(LIST, teams({ A: "古い応答" }));
    d.sees("");
  },
);

it(
  "取得の途中で古くした一覧は、その応答が届いた後に入っても、出さずに取り直しを待つ",
  [TEAMS, { "PATCH /api/teams/A": {} }],
  function* (d) {
    yield* d.go(TEAM_A);
    d.on(LIST, HELD);
    yield* d.go(TEAMS);
    yield* d.go(TEAM_A);
    yield* d.type("チーム名", "新");
    yield* d.press("名前を変える");
    yield* d.answer(LIST, teams({ A: "古い応答" }));
    yield* d.go(TEAMS);
    d.look();
    d.shows(`
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      … 読み込み中…
    `);
  },
);

it(
  "先に取得した画面は、次の 1 回だけは取り直さず、その次に入る時は取り直す",
  TEAMS,
  function* (d) {
    yield* d.hover("開発");
    yield* d.go(TEAM_A);
    d.look();
    yield* d.go(TEAMS);
    yield* d.go(TEAM_A);
    d.sends(`
      → GET /api/me
      → GET /api/teams
      → GET /api/me
      → GET /api/teams/A
    `);
  },
);

it(
  "先に始めた取得の応答が届く前に入っても、取得を増やさずに待つ",
  [TEAMS, { [DETAIL]: HELD }],
  function* (d) {
    yield* d.hover("開発");
    yield* d.go(TEAM_A);
    d.shows(`
      → GET /api/teams/A
      → GET /api/me
      [チーム](/dashboard/teams)
      … 読み込み中…
    `);
    yield* d.answer(DETAIL, team({ skills: [], assigned: [], levels: {} }));
    d.sees(`
      - … 読み込み中…
      + # 開発
      + ## 星取表
      + 下のスキルを足してメンバーを割り当てると、ここに星取表が出ます
      + ## スキル
      + 星取表の列になります
      + スキルがありません
      + スキル名*=（スキル名） ‹スキルを足す›
      + ## 割り当てたメンバー
      + 星取表の行になります
      + 割り当てたメンバーがいません
      + 割り当てるメンバー=「山田」▾4 ‹割り当てる›
      + ## チーム名
      + チーム名*=「開発」 ‹名前を変える›
      + チームを削除すると、スキル・割り当て・記入したレベルも消えます
      + ‹チームを削除›
    `);
  },
);

it(
  "先に始めた取得が失敗していたら、入る時に取り直す",
  [TEAMS, { [DETAIL]: BROKEN }],
  function* (d) {
    yield* d.hover("開発");
    yield* d.go(TEAM_A);
    d.sends(`
      → GET /api/teams/A
      → GET /api/me
      → GET /api/teams/A
    `);
  },
);

it("値のある画面の link に乗せても、先に取得しない", TEAMS, function* (d) {
  yield* d.go(TEAM_A);
  yield* d.go(TEAMS);
  d.look();
  yield* d.hover("開発");
  yield* d.hover("Taimei");
  d.sees("");
});

it(
  "更新の後の取り直しが失敗しても、前の値を出し続ける",
  [TEAM_A, { "PATCH /api/teams/A": {} }],
  function* (d) {
    d.on(DETAIL, BROKEN);
    yield* d.type("チーム名", "新");
    yield* d.press("名前を変える");
    d.sees(`
      → PATCH /api/teams/A {"name":"新"}
      → GET /api/teams/A
      - チーム名*=「開発」 ‹名前を変える›
      + チーム名*=「新」 ‹名前を変える›
    `);
  },
);

for (const [result, answer] of [
  ["成功しても", {}],
  ["失敗しても", refused("TeamNotFound")],
] as const) {
  it(
    `チームを消した後に、待っていた名前の変更が${result}、消したチームへ戻ると前の画面を出さない`,
    [TEAM_A, { "PATCH /api/teams/A": HELD, "DELETE /api/teams/A": {} }],
    function* (d) {
      yield* d.press("名前を変える");
      yield* d.press("チームを削除");
      d.on(DETAIL, refused("TeamNotFound"));
      yield* d.answer("PATCH /api/teams/A", answer);
      d.look();
      yield* d.go(TEAM_A);
      d.shows(`
        → GET /api/me
        → GET /api/teams/A
        [チーム](/dashboard/teams)
        チームが見つかりません
      `);
    },
  );
}

it(
  "名前を変える応答を待つ間に一覧へ移っていれば、成功した時に前の一覧を出したまま取り直して替える",
  [TEAM_A, { "PATCH /api/teams/A": HELD }],
  function* (d) {
    yield* d.type("チーム名", "新しい名前");
    yield* d.press("名前を変える");
    yield* d.go(TEAMS);
    d.look();
    d.on(LIST, HELD);
    yield* d.answer("PATCH /api/teams/A", {});
    d.sees(`
      → GET /api/teams
      → GET /api/teams/A
    `);
    yield* d.answer(LIST, teams({ A: "新しい名前", B: "営業" }));
    d.sees(`
      - - [開発](/dashboard/teams/A)
      + - [新しい名前](/dashboard/teams/A)
    `);
  },
);

it(
  "チームを消す応答を待つ間に一覧へ移っていれば、成功した時に一覧を取り直して、消したチームを消す",
  [TEAM_A, { "DELETE /api/teams/A": HELD }],
  function* (d) {
    yield* d.press("チームを削除");
    yield* d.go(TEAMS);
    d.look();
    d.on(LIST, teams({ B: "営業" }));
    yield* d.answer("DELETE /api/teams/A", {});
    d.sees(`
      → GET /api/teams
      - - [開発](/dashboard/teams/A)
    `);
  },
);
