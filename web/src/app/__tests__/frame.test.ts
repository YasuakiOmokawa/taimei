import { expect } from "vitest";
import {
  BROKEN,
  HELD,
  it,
  itOpening,
  MANAGER,
  MEMBERS,
  markedAs,
  networkDown,
  refused,
  SESSION_UNVERIFIED_MESSAGE,
  TEAM_A,
  TEAMS,
  teams,
} from "./dashboard";

itOpening(
  "自分の応答が届くまで何も出さず、届くと枠を出す。画面の取得は待たずに始める",
  [MEMBERS, { "GET /api/me": HELD }],
  function* (d) {
    d.showsAll(`
      → GET /api/me
      → GET /api/members
    `);
    expect(d.title()).toBe("Taimei");
    yield* d.answer("GET /api/me", MANAGER);
    d.showsAll(`
      [Taimei](/dashboard/teams)
      [チーム](/dashboard/teams) **[メンバー](/dashboard/members)**
      山田 [設定](/auth/account)↗
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      | 名前 | メールアドレス | 役割 |
      | 山田 | yamada@example.com | オーナー |
      [プライバシーポリシー](/privacy)
    `);
  },
);

for (const [failure, answer, message] of [
  ["契約の外の失敗", BROKEN, "画面を読み込めませんでした"],
  ["通信の失敗", networkDown, "画面を読み込めませんでした"],
  [
    "session を確かめられない失敗",
    refused("SessionUnverified"),
    SESSION_UNVERIFIED_MESSAGE,
  ],
] as const) {
  itOpening(
    `自分の取得が${failure}で終わると、枠を出さずに文言だけを出す`,
    [TEAMS, { "GET /api/me": answer }],
    function* (d) {
      d.look();
      d.showsAll(message);
      expect(d.title()).toBe("Taimei");
    },
  );
}

itOpening(
  "知らない path では、自分だけを取得し、枠の中に Not Found を出す",
  "/dashboard/no-such-page",
  function* (d) {
    d.shows(`
      → GET /api/me
      Not Found
    `);
  },
);

itOpening(
  "/dashboard で開くと、履歴を増やさずに一覧の URL へ置き換え、取得は 1 回ずつ",
  "/dashboard",
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      チーム名*=（チーム名） ‹チームを作る›
      - [開発](/dashboard/teams/A)
      - [営業](/dashboard/teams/B)
    `);
    expect(d.history()).toEqual([TEAMS]);
  },
);

it(
  "nav は今の画面の link に印を付け、チームの画面も一覧の側に入れる",
  TEAMS,
  function* (d) {
    d.on("GET /api/members", HELD);
    yield* d.go(MEMBERS);
    d.sees(`
      → GET /api/me
      → GET /api/members
      - **[チーム](/dashboard/teams)** [メンバー](/dashboard/members)
      + [チーム](/dashboard/teams) **[メンバー](/dashboard/members)**
      - # チーム
      - チームを開くと、星取表を見て自分のレベルを記入できます
      - チーム名*=（チーム名） ‹チームを作る›
      - - [開発](/dashboard/teams/A)
      - - [営業](/dashboard/teams/B)
      + # メンバー
      + 事業所に所属している人です。チームへの割り当てはチームの画面で行います
      + [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      + … 読み込み中…
    `);
    d.on("GET /api/teams/A", HELD);
    yield* d.go(TEAM_A);
    d.sees(`
      → GET /api/me
      → GET /api/teams/A
      - [チーム](/dashboard/teams) **[メンバー](/dashboard/members)**
      + **[チーム](/dashboard/teams)** [メンバー](/dashboard/members)
      - # メンバー
      - 事業所に所属している人です。チームへの割り当てはチームの画面で行います
      - [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      + [チーム](/dashboard/teams)
    `);
  },
);

it("今の画面の link を押し直すと、取り直して先頭へ戻る", TEAMS, function* (d) {
  yield* d.go(TEAMS);
  d.sees(`
    → GET /api/me
    → GET /api/teams
    → scroll 0 instant
  `);
});

it(
  "nav のメンバーにカーソルを乗せると先に取得し、入った時は取り直さない",
  TEAMS,
  function* (d) {
    yield* d.hover("メンバー");
    d.sees(`
      → GET /api/members
    `);
    yield* d.go(MEMBERS);
    d.sends(`
      → GET /api/me
    `);
  },
);

itOpening(
  "取得のどちらもログイン切れなら、今の画面に戻るログインへ 1 回だけ移る",
  [
    TEAMS,
    {
      "GET /api/me": refused("Unauthenticated"),
      "GET /api/teams": refused("Unauthenticated"),
    },
  ],
  function* (d) {
    d.showsAll(`
      → GET /api/me
      → GET /api/teams
      → 移る /auth?callbackUrl=/dashboard/teams
    `);
  },
);

const MARKED = {
  "GET /api/me": markedAs("company_a u_1", MANAGER),
  "GET /api/teams": markedAs("company_a u_1", teams({ A: "開発" })),
};

it(
  "応答の session の印が最初と違うと、document を 1 回だけ読み直す",
  [TEAMS, MARKED],
  function* (d) {
    d.on("GET /api/me", markedAs("company_b u_1", MANAGER));
    d.on("GET /api/members", markedAs("company_b u_1", { members: [] }));
    yield* d.go(MEMBERS);
    d.shows(`
      → GET /api/me
      → GET /api/members
      → 読み直す
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      … 読み込み中…
    `);
  },
);

it(
  "ログイン切れと session の変化が重なっても、document を離れるのは 1 回だけ",
  [TEAMS, MARKED],
  function* (d) {
    d.on("GET /api/me", refused("Unauthenticated"));
    d.on("GET /api/members", markedAs("company_b u_1", { members: [] }));
    yield* d.go(MEMBERS);
    d.shows(`
      → GET /api/me
      → GET /api/members
      → 移る /auth?callbackUrl=/dashboard/members
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      … 読み込み中…
    `);
  },
);
