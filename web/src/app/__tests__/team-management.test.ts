import { expect } from "vitest";
import {
  BROKEN,
  HELD,
  it,
  MEMBERS,
  refused,
  TEAM_A,
  TEAM_B,
  TEAMS,
  team,
  teams,
} from "./dashboard";

it(
  "名前を変えると、取り直した名前を見出しと入力に出し、次の一覧は変える前の名前を出さずに取り直しを待つ",
  [
    TEAMS,
    { "PATCH /api/teams/A": {}, "GET /api/teams/A": team({ name: "前" }) },
  ],
  function* (d) {
    yield* d.go(TEAM_A);
    d.look();
    d.on("GET /api/teams/A", team({ name: "後" }));
    yield* d.type("チーム名", "  後  ");
    yield* d.enter("チーム名");
    d.sees(`
      → PATCH /api/teams/A {"name":"  後  "}
      → GET /api/teams/A
      - # 前
      + # 後
      - チーム名*=「前」 ‹名前を変える›
      + チーム名*=「後」 ‹名前を変える›
    `);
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
  "管理の更新の後の取り直しを待つ間は、管理の操作だけが押せず、送っても何も起きない",
  [TEAM_A, { "POST /api/teams/A/skills": {}, "GET /api/teams/A": team() }],
  function* (d) {
    d.on("GET /api/teams/A", HELD);
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.sees(`
      → POST /api/teams/A/skills {"name":"テスト"}
      → GET /api/teams/A
      - - 設計 ‹削除: 設計 を削除›
      - - 実装 ‹削除: 実装 を削除›
      - スキル名*=（スキル名） ‹スキルを足す›
      + - 設計 ‹削除: 設計 を削除›×
      + - 実装 ‹削除: 実装 を削除›×
      + スキル名*=（スキル名） ‹スキルを足す›×
      - - 山田 ‹外す: 山田 を外す›
      - - 鈴木 ‹外す: 鈴木 を外す›
      - 割り当てるメンバー=「田中」▾2 ‹割り当てる›
      + - 山田 ‹外す: 山田 を外す›×
      + - 鈴木 ‹外す: 鈴木 を外す›×
      + 割り当てるメンバー=「田中」▾2 ‹割り当てる›×
      - チーム名*=「開発」 ‹名前を変える›
      + チーム名*=「開発」 ‹名前を変える›×
      - ‹チームを削除›
      + ‹チームを削除›×
    `);
    for (const field of ["スキル名", "割り当てるメンバー", "チーム名"]) {
      yield* d.ignored(d.enter(field));
    }
    d.sees("");
    yield* d.answer(
      "GET /api/teams/A",
      team({ skills: ["設計", "実装", "テスト"] }),
    );
    d.sees(`
      - | メンバー | 設計 | 実装 |
      - | 山田 | ○一人でできる | —未記入 |
      - | 鈴木 | —未記入 | —未記入 |
      - | 偏り | 偏り | 偏り |
      - | 学びたい | 0 | 0 |
      + | メンバー | 設計 | 実装 | テスト |
      + | 山田 | ○一人でできる | —未記入 | —未記入 |
      + | 鈴木 | —未記入 | —未記入 | —未記入 |
      + | 偏り | 偏り | 偏り | 偏り |
      + | 学びたい | 0 | 0 | 0 |
      + - テスト テスト のレベル=「—: 未記入」▾5 [ ] テスト を学びたい 学びたい
      - - 設計 ‹削除: 設計 を削除›×
      - - 実装 ‹削除: 実装 を削除›×
      - スキル名*=（スキル名） ‹スキルを足す›×
      + - 設計 ‹削除: 設計 を削除›
      + - 実装 ‹削除: 実装 を削除›
      + - テスト ‹削除: テスト を削除›
      + スキル名*=（スキル名） ‹スキルを足す›
      - - 山田 ‹外す: 山田 を外す›×
      - - 鈴木 ‹外す: 鈴木 を外す›×
      - 割り当てるメンバー=「田中」▾2 ‹割り当てる›×
      + - 山田 ‹外す: 山田 を外す›
      + - 鈴木 ‹外す: 鈴木 を外す›
      + 割り当てるメンバー=「田中」▾2 ‹割り当てる›
      - チーム名*=「開発」 ‹名前を変える›×
      + チーム名*=「開発」 ‹名前を変える›
      - ‹チームを削除›×
      + ‹チームを削除›
    `);
  },
);

it(
  "選んだ人を割り当てると、選択を先頭の候補に戻し、取り直しが届くと、一覧と星取表に出して候補から外す",
  [TEAM_A, { "PUT /api/teams/A/assignments/u_5": {} }],
  function* (d) {
    d.on("GET /api/teams/A", HELD);
    yield* d.choose("割り当てるメンバー", "u_5");
    yield* d.press("割り当てる");
    d.sends(`
      → PUT /api/teams/A/assignments/u_5
      → GET /api/teams/A
    `);
    expect(d.screen()).toContain("割り当てるメンバー=「田中」▾2 ‹割り当てる›×");
    yield* d.answer(
      "GET /api/teams/A",
      team({ assigned: ["u_3", "u_1", "u_5"] }),
    );
    expect(d.screen()).toEqual(
      expect.arrayContaining([
        "| 佐藤 | —未記入 | —未記入 |",
        "- 佐藤 ‹外す: 佐藤 を外す›",
        "割り当てるメンバー=「田中」▾1 ‹割り当てる›",
      ]),
    );
  },
);

it(
  "選ばずに割り当てると、先頭の候補を送る",
  [TEAM_A, { "PUT /api/teams/A/assignments/u_4": {} }],
  function* (d) {
    yield* d.press("割り当てる");
    d.sees(`
      → PUT /api/teams/A/assignments/u_4
      → GET /api/teams/A
    `);
  },
);

it(
  "選んだ人が取り直しで候補から消えたら、先頭の候補を出して送る",
  [
    TEAM_A,
    {
      "POST /api/teams/A/skills": {},
      "PUT /api/teams/A/assignments/u_3": {},
    },
  ],
  function* (d) {
    yield* d.choose("割り当てるメンバー", "u_5");
    d.on("GET /api/teams/A", team({ assigned: ["u_1", "u_5"] }));
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.look();
    yield* d.press("割り当てる");
    d.sends(`
      → PUT /api/teams/A/assignments/u_3
      → GET /api/teams/A
    `);
  },
);

it(
  "書きかけの名前は、ほかの更新の取り直しでは残し、チームの名前が変わっていたら捨てる",
  [TEAM_A, { "POST /api/teams/A/skills": {}, "PATCH /api/teams/A": {} }],
  function* (d) {
    yield* d.type("チーム名", "書きかけ");
    d.look();
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.sees(`
      → POST /api/teams/A/skills {"name":"テスト"}
      → GET /api/teams/A
    `);
    d.on("GET /api/teams/A", team({ name: "人が変えた名前" }));
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.sees(`
      → POST /api/teams/A/skills {"name":"テスト"}
      → GET /api/teams/A
      - # 開発
      + # 人が変えた名前
      - チーム名*=「書きかけ」 ‹名前を変える›
      + チーム名*=「人が変えた名前」 ‹名前を変える›
    `);
    yield* d.press("名前を変える");
    d.sends(`
      → PATCH /api/teams/A {"name":"人が変えた名前"}
      → GET /api/teams/A
    `);
  },
);

for (const [name, button, request, question, after] of [
  [
    "スキルの削除",
    "設計 を削除",
    "DELETE /api/skills/設計",
    "スキル「設計」を削除します。このスキルに記入したレベルも消え、元に戻せません。",
    team({ skills: ["実装"], levels: {} }),
  ],
  [
    "割り当てを外すこと",
    "鈴木 を外す",
    "DELETE /api/teams/A/assignments/u_3",
    "鈴木 をこのチームから外します。このチームに記入したレベルも消え、元に戻せません。",
    team({ assigned: ["u_1"] }),
  ],
] as const) {
  it(
    `${name}は、確認を取り消すと送らず、確認すると送って、取り直した一覧から消す`,
    [TEAM_A, { [request]: {} }],
    function* (d) {
      d.dismissNextConfirm();
      yield* d.press(button);
      d.sees(`→ 確認「${question}」取り消す`);
      d.on("GET /api/teams/A", after);
      yield* d.press(button);
      d.sends(`
        → 確認「${question}」OK
        → ${request}
        → GET /api/teams/A
      `);
      expect(d.screen().join("\n")).not.toContain(button);
    },
  );
}

it(
  "名前を変えた後に、別の管理者が元の名前に戻すと、入力も元の名前を出し、押してもその名前を送る",
  [TEAM_A, { "PATCH /api/teams/A": {} }],
  function* (d) {
    d.on("GET /api/teams/A", team({ name: "新しい名前" }));
    yield* d.type("チーム名", "新しい名前");
    yield* d.press("名前を変える");
    d.look();
    d.on("GET /api/teams/A", team());
    yield* d.press("名前を変える");
    yield* d.press("名前を変える");
    d.sees(`
      → PATCH /api/teams/A {"name":"新しい名前"}
      → GET /api/teams/A
      → PATCH /api/teams/A {"name":"開発"}
      → GET /api/teams/A
      - # 新しい名前
      + # 開発
      - チーム名*=「新しい名前」 ‹名前を変える›
      + チーム名*=「開発」 ‹名前を変える›
    `);
  },
);

it(
  "失敗の後にもう一度押して確認を取り消すと、前の失敗の文言に戻す",
  [TEAM_A, { "DELETE /api/teams/A": BROKEN }],
  function* (d) {
    yield* d.press("チームを削除");
    d.look();
    d.dismissNextConfirm();
    yield* d.press("チームを削除");
    d.sees(`
      → 確認「「開発」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。」取り消す
    `);
  },
);

it(
  "チームを消すと、履歴に積んで一覧へ移り、消す前の一覧を出さずに取り直しを待つ。消したチームへ戻ると取り直す",
  [TEAMS, { "DELETE /api/teams/A": {} }],
  function* (d) {
    yield* d.go(TEAM_A);
    d.look();
    d.on("GET /api/teams", HELD);
    yield* d.press("チームを削除");
    d.shows(`
      → 確認「「開発」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。」OK
      → DELETE /api/teams/A
      → GET /api/me
      → GET /api/teams
      # チーム
      チームを開くと、星取表を見て自分のレベルを記入できます
      … 読み込み中…
    `);
    expect(d.history()).toEqual([TEAMS, TEAM_A, TEAMS]);
    yield* d.answer("GET /api/teams", teams({ B: "営業" }));
    d.sees(`
      - … 読み込み中…
      + チーム名*=（チーム名） ‹チームを作る›
      + - [営業](/dashboard/teams/B)
    `);
    d.on("GET /api/teams/A", refused("TeamNotFound"));
    yield* d.go(TEAM_A);
    d.shows(`
      → GET /api/me
      → GET /api/teams/A
      [チーム](/dashboard/teams)
      チームが見つかりません
    `);
  },
);

it(
  "削除の応答が届く前に別の画面へ移っていれば、その画面のまま",
  [TEAM_A, { "DELETE /api/teams/A": HELD }],
  function* (d) {
    yield* d.press("チームを削除");
    yield* d.go(MEMBERS);
    d.look();
    yield* d.answer("DELETE /api/teams/A", {});
    d.sees("");
    expect(d.history()).toEqual([TEAM_A, MEMBERS]);
  },
);

it(
  "応答を待つ間に別のチームへ移っても、そのチームの操作は止まらず、戻ると送った値のまま押せない",
  [TEAM_A, { "POST /api/teams/A/skills": HELD }],
  function* (d) {
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    const sending = d.screen();
    yield* d.go(TEAM_B);
    expect(d.screen()).toContain("スキル名*=（スキル名） ‹スキルを足す›");
    yield* d.go(TEAM_A);
    expect(d.screen()).toEqual(sending);
    yield* d.go(MEMBERS);
    d.look();
    yield* d.answer("POST /api/teams/A/skills", {});
    d.sees("→ GET /api/teams/A");
  },
);

it(
  "選んで割り当てた応答を待つ間に離れて戻り、失敗した後に送り直しても、選んだ人を送る",
  [TEAM_A, { "PUT /api/teams/A/assignments/u_5": HELD }],
  function* (d) {
    yield* d.choose("割り当てるメンバー", "u_5");
    yield* d.press("割り当てる");
    yield* d.go(TEAMS);
    yield* d.go(TEAM_A);
    yield* d.answer("PUT /api/teams/A/assignments/u_5", BROKEN);
    d.look();
    yield* d.press("割り当てる");
    d.sees(`
      → PUT /api/teams/A/assignments/u_5
      - 割り当てるメンバー=「佐藤」▾2 ‹割り当てる›
      - ⚠ 割り当てられませんでした
      + 割り当てるメンバー=「佐藤」▾2 ‹割り当てる›×
    `);
  },
);

it(
  "応答を待つ間に打った次のスキル名は、成功しても消えない",
  [TEAM_A, { "POST /api/teams/A/skills": HELD }],
  function* (d) {
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    yield* d.type("スキル名", "次のスキル");
    d.look();
    yield* d.answer("POST /api/teams/A/skills", {});
    d.sees(`
      → GET /api/teams/A
      - スキル名*=「次のスキル」 ‹スキルを足す›×
      + スキル名*=「次のスキル」 ‹スキルを足す›
    `);
  },
);

const THREE_CANDIDATES = {
  u_1: "山田",
  u_3: "鈴木",
  u_4: "田中",
  u_5: "佐藤",
  u_6: "高橋",
};

it(
  "割り当ての応答を待つ間に次の人を選び、続けて割り当てると、その人を割り当てる",
  [
    TEAM_A,
    {
      "GET /api/teams/A": team({ members: THREE_CANDIDATES }),
      "PUT /api/teams/A/assignments/u_4": HELD,
      "PUT /api/teams/A/assignments/u_6": {},
    },
  ],
  function* (d) {
    yield* d.press("割り当てる");
    yield* d.choose("割り当てるメンバー", "u_6");
    d.on(
      "GET /api/teams/A",
      team({ assigned: ["u_3", "u_1", "u_4"], members: THREE_CANDIDATES }),
    );
    yield* d.answer("PUT /api/teams/A/assignments/u_4", {});
    yield* d.press("割り当てる");
    d.sends(`
      → PUT /api/teams/A/assignments/u_4
      → GET /api/teams/A
      → PUT /api/teams/A/assignments/u_6
      → GET /api/teams/A
    `);
  },
);

it(
  "選んだ人が候補から消えて先頭の候補を割り当てた後は、消えた人が候補に戻っても、先頭の候補を出す",
  [
    TEAM_A,
    {
      "POST /api/teams/A/skills": {},
      "PUT /api/teams/A/assignments/u_3": {},
      "DELETE /api/teams/A/assignments/u_5": {},
    },
  ],
  function* (d) {
    yield* d.choose("割り当てるメンバー", "u_5");
    d.on("GET /api/teams/A", team({ assigned: ["u_1", "u_5"] }));
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.on("GET /api/teams/A", team({ assigned: ["u_1", "u_5", "u_3"] }));
    yield* d.press("割り当てる");
    d.on("GET /api/teams/A", team({ assigned: ["u_1", "u_3"] }));
    yield* d.press("佐藤 を外す");
    expect(d.screen()).toContain("割り当てるメンバー=「田中」▾2 ‹割り当てる›");
  },
);
