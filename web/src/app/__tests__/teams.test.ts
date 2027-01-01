import { expect } from "vitest";
import {
  BROKEN,
  HELD,
  it,
  itOpening,
  MEMBER,
  MEMBERS,
  refused,
  TEAM_A,
  TEAMS,
  teams,
} from "./dashboard";

const CREATED = { id: "00000000-0000-4000-8000-0000000000cc" };

itOpening(
  "一覧の応答を待つ間は読み込み中を、届くと、届いた順にチームへの link を出す",
  [TEAMS, { "GET /api/teams": HELD }],
  function* (d) {
    d.showsAll(`
      → GET /api/me
      → GET /api/teams
      [Taimei](/dashboard/teams)
      **[チーム](/dashboard/teams)** [メンバー](/dashboard/members)
      山田 [設定](/auth/account)↗
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      … 読み込み中…
      [プライバシーポリシー](/privacy)
    `);
    yield* d.answer("GET /api/teams", teams({ B: "営業", A: "開発" }));
    d.sees(`
      - … 読み込み中…
      + チーム名*=（チーム名） ‹チームを作る›
      + - [営業](/dashboard/teams/B)
      + - [開発](/dashboard/teams/A)
    `);
  },
);

itOpening(
  "管理者でないメンバーには、作成の form を出さない",
  [TEAMS, { "GET /api/me": MEMBER }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      - [開発](/dashboard/teams/A)
      - [営業](/dashboard/teams/B)
    `);
  },
);

itOpening(
  "チームの無い事業所の管理者には、作る案内を出す",
  [TEAMS, { "GET /api/teams": teams({}) }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=（チーム名） ‹チームを作る›
      まだチームがありません。チームを作ると、スキルを足してメンバーを割り当てられます
    `);
  },
);

itOpening(
  "どのチームにも割り当てられていないメンバーには、割り当てを頼む案内を出す",
  [TEAMS, { "GET /api/me": MEMBER, "GET /api/teams": teams({}) }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      まだどのチームにも割り当てられていません。管理者に割り当てを頼んでください
    `);
  },
);

itOpening(
  "一覧の取得が失敗すると、作成の form を出さずに文言を出す",
  [TEAMS, { "GET /api/teams": BROKEN }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チームを取得できませんでした
    `);
  },
);

it(
  "チームを作ると、作ったチームへ移り、次の一覧は前の一覧を出さずに取り直しを待つ",
  [TEAMS, { "POST /api/teams": CREATED, "GET /api/teams/NEW": HELD }],
  function* (d) {
    yield* d.type("チーム名", "新しいチーム");
    yield* d.press("チームを作る");
    d.shows(`
      → POST /api/teams {"name":"新しいチーム"}
      → GET /api/me
      → GET /api/teams/NEW
      [チーム](/dashboard/teams)
      … 読み込み中…
    `);
    expect(d.history()).toEqual([TEAMS, "/dashboard/teams/NEW"]);
    d.on("GET /api/teams", HELD);
    yield* d.go(TEAMS);
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      … 読み込み中…
    `);
  },
);

it(
  "作成が失敗すると名前を残して文言を出し、送り直すと文言を消す",
  [TEAMS, { "POST /api/teams": refused("DuplicateName") }],
  function* (d) {
    yield* d.type("チーム名", "開発");
    yield* d.enter("チーム名");
    d.sees(`
      → POST /api/teams {"name":"開発"}
      - チーム名*=（チーム名） ‹チームを作る›
      + チーム名*=「開発」 ‹チームを作る›
      + ⚠ 同じ名前がすでにあります
    `);
    d.on("POST /api/teams", HELD);
    yield* d.press("チームを作る");
    d.sees(`
      → POST /api/teams {"name":"開発"}
      - チーム名*=「開発」 ‹チームを作る›
      - ⚠ 同じ名前がすでにあります
      + チーム名*=「開発」 ‹チームを作る›×
    `);
  },
);

it(
  "作成が失敗した後に一覧を離れて戻ると、前の一覧を先に出し、名前と文言は消えている",
  [TEAMS, { "POST /api/teams": refused("DuplicateName") }],
  function* (d) {
    yield* d.type("チーム名", "開発");
    yield* d.enter("チーム名");
    yield* d.go(MEMBERS);
    d.look();
    d.on("GET /api/teams", HELD);
    yield* d.go(TEAMS);
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=（チーム名） ‹チームを作る›
      - [開発](/dashboard/teams/A)
      - [営業](/dashboard/teams/B)
    `);
  },
);

it(
  "作成の応答を待つ間に一覧を離れて戻っても、成功すると作ったチームへ移る",
  [TEAMS, { "POST /api/teams": HELD, "GET /api/teams/NEW": HELD }],
  function* (d) {
    yield* d.type("チーム名", "新しいチーム");
    yield* d.press("チームを作る");
    yield* d.go(MEMBERS);
    yield* d.go(TEAMS);
    yield* d.answer("POST /api/teams", CREATED);
    expect(d.history().at(-1)).toBe("/dashboard/teams/NEW");
  },
);

it("指で触れただけの link は、先に取得しない", TEAMS, function* (d) {
  yield* d.ignored(d.hover("開発", "touch"));
  yield* d.ignored(d.hover("メンバー", "touch"));
  d.sees("");
});

it(
  "作成の応答が届く前に別の画面へ移っていれば、その画面のままで、一覧を開くと作ったチームが出る",
  [TEAMS, { "POST /api/teams": HELD }],
  function* (d) {
    yield* d.type("チーム名", "新しいチーム");
    yield* d.press("チームを作る");
    yield* d.go(MEMBERS);
    d.look();
    yield* d.answer("POST /api/teams", CREATED);
    d.sees("");
    expect(d.history()).toEqual([TEAMS, MEMBERS]);
    d.on("GET /api/teams", teams({ NEW: "新しいチーム" }));
    yield* d.go(TEAMS);
    expect(d.screen()).toContain("- [新しいチーム](/dashboard/teams/NEW)");
  },
);

it(
  "作成の応答を待つ間に別のチームの名前を変えて戻り、一覧の取り直しより先に作成が失敗しても、送った名前を残す",
  [TEAMS, { "POST /api/teams": HELD, "PATCH /api/teams/A": {} }],
  function* (d) {
    yield* d.type("チーム名", "新しいチーム");
    yield* d.press("チームを作る");
    yield* d.go(TEAM_A);
    yield* d.press("名前を変える");
    d.on("GET /api/teams", HELD);
    yield* d.go(TEAMS);
    yield* d.answer("POST /api/teams", refused("DuplicateName"));
    yield* d.answer("GET /api/teams", teams({ A: "開発" }));
    d.look();
    d.shows(`
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=「新しいチーム」 ‹チームを作る›
      ⚠ 同じ名前がすでにあります
      - [開発](/dashboard/teams/A)
    `);
  },
);
