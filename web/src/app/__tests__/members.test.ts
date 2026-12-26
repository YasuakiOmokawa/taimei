import { BROKEN, HELD, itOpening, MEMBERS } from "./dashboard";

itOpening(
  "応答を待つ間は読み込み中を、届くと届いた順にメンバーの表を出す。招待は新しいタブで開く",
  [MEMBERS, { "GET /api/members": HELD }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/members
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      … 読み込み中…
    `);
    yield* d.answer("GET /api/members", {
      members: [
        { name: "鈴木", email: "suzuki@example.com", role: "OWNER" },
        { name: "山田", email: "yamada@example.com", role: "ADMIN" },
        { name: "田中", email: "tanaka@example.com", role: "MEMBER" },
      ],
    });
    d.sees(`
      - … 読み込み中…
      + | 名前 | メールアドレス | 役割 |
      + | 鈴木 | suzuki@example.com | オーナー |
      + | 山田 | yamada@example.com | 管理者 |
      + | 田中 | tanaka@example.com | メンバー |
    `);
  },
);

itOpening(
  "メンバーがいなければ、列の見出しだけの表を出す",
  [MEMBERS, { "GET /api/members": { members: [] } }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/members
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      | 名前 | メールアドレス | 役割 |
    `);
  },
);

itOpening(
  "取得が失敗すると、招待を残したまま文言を出す",
  [MEMBERS, { "GET /api/members": BROKEN }],
  function* (d) {
    d.shows(`
      → GET /api/me
      → GET /api/members
      # メンバー
      事業所に所属している人です。チームへの割り当てはチームの画面で行います
      [メンバーを招待(新しいタブで開きます)](/auth/account/members)↗
      メンバー一覧を取得できませんでした
    `);
  },
);
