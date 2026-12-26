import { expect } from "vitest";
import type { Dashboard } from "./dashboard";
import {
  HELD,
  it,
  MEMBER,
  refused,
  TEAM_A,
  TEAM_B,
  TEAMS,
  team,
} from "./dashboard";

const SAVE = "PUT /api/teams/A/my-levels";

const PAGE = { "GET /api/me": MEMBER };

function* fillAndSave(d: Dashboard) {
  yield* d.choose("設計 のレベル", "3");
  yield* d.toggle("実装 を学びたい");
  yield* d.press("保存");
}

const LEVELS_OF_BOTH = team({
  levels: { u_1: [["設計", 2]], u_3: [["設計", 0, true]] },
});

const LEVELS_WRITTEN_ELSEWHERE = team({
  levels: {
    u_1: [
      ["設計", 1],
      ["実装", 2],
    ],
  },
});

it(
  "保存すると、応答を待たずに星取表の自分の行だけに出し、成功してもチームを取り直さない。学びたいだけのスキルは未経験として送る",
  [TEAM_A, { ...PAGE, "GET /api/teams/A": LEVELS_OF_BOTH, [SAVE]: HELD }],
  function* (d) {
    yield* fillAndSave(d);
    d.sees(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":3,"wantsToLearn":false},{"skillId":"実装","level":0,"wantsToLearn":true}]}
      - | 山田 | ○一人でできる | —未記入 |
      + | 山田 | ◎教えられる | 学未経験、学びたい |
      - | 学びたい | 1 | 0 |
      + | 学びたい | 1 | 1 |
      - - 設計 設計 のレベル=「○: 一人でできる」▾4 [ ] 設計 を学びたい 学びたい
      - - 実装 実装 のレベル=「—: 未記入」▾5 [ ] 実装 を学びたい 学びたい
      - ‹保存›
      + - 設計 設計 のレベル=「◎: 教えられる」▾4 [ ] 設計 を学びたい 学びたい
      + - 実装 実装 のレベル=「空欄: 未経験」▾4 [x] 実装 を学びたい 学びたい
      + ‹保存›×
    `);
    yield* d.answer(SAVE, {});
    d.sees(`
      - ‹保存›×
      + ‹保存›
    `);
  },
);

it(
  "保存が失敗すると、星取表は前の値に戻し、記入した値は残して文言を出す",
  [TEAM_A, { ...PAGE, [SAVE]: refused("NotAssigned") }],
  function* (d) {
    yield* fillAndSave(d);
    d.sees(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":3,"wantsToLearn":false},{"skillId":"実装","level":0,"wantsToLearn":true}]}
      → GET /api/teams/A
      - - 設計 設計 のレベル=「○: 一人でできる」▾4 [ ] 設計 を学びたい 学びたい
      - - 実装 実装 のレベル=「—: 未記入」▾5 [ ] 実装 を学びたい 学びたい
      + - 設計 設計 のレベル=「◎: 教えられる」▾4 [ ] 設計 を学びたい 学びたい
      + - 実装 実装 のレベル=「—: 未記入」▾5 [x] 実装 を学びたい 学びたい
      + ⚠ チームに割り当てられた人だけが記入できます
    `);
  },
);

it(
  "応答を待つ間に選び直しても、星取表は送った値のままで、もう一度は送らない",
  [TEAM_A, { ...PAGE, [SAVE]: HELD }],
  function* (d) {
    yield* fillAndSave(d);
    d.look();
    yield* d.choose("設計 のレベル", "1");
    yield* d.enter("設計 のレベル");
    d.sees(`
      - - 設計 設計 のレベル=「◎: 教えられる」▾4 [ ] 設計 を学びたい 学びたい
      + - 設計 設計 のレベル=「△: 支援があればできる」▾4 [ ] 設計 を学びたい 学びたい
    `);
    yield* d.answer(SAVE, {});
    d.sees(`
      - ‹保存›×
      + ‹保存›
    `);
  },
);

it(
  "保存した後に別の端末で書き直した値を受け取ると、その値を出し、保存を押してもその値を送る",
  [TEAM_A, { "PATCH /api/teams/A": {}, [SAVE]: {} }],
  function* (d) {
    yield* fillAndSave(d);
    d.look();
    d.on("GET /api/teams/A", LEVELS_WRITTEN_ELSEWHERE);
    yield* d.press("名前を変える");
    yield* d.press("保存");
    d.sees(`
      → PATCH /api/teams/A {"name":"開発"}
      → GET /api/teams/A
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":1,"wantsToLearn":false},{"skillId":"実装","level":2,"wantsToLearn":false}]}
      - | 山田 | ◎教えられる | 学未経験、学びたい |
      + | 山田 | △支援があればできる | ○一人でできる |
      - | 学びたい | 0 | 1 |
      + | 学びたい | 0 | 0 |
      - - 設計 設計 のレベル=「◎: 教えられる」▾4 [ ] 設計 を学びたい 学びたい
      - - 実装 実装 のレベル=「空欄: 未経験」▾4 [x] 実装 を学びたい 学びたい
      + - 設計 設計 のレベル=「△: 支援があればできる」▾4 [ ] 設計 を学びたい 学びたい
      + - 実装 実装 のレベル=「○: 一人でできる」▾4 [ ] 実装 を学びたい 学びたい
    `);
  },
);

it(
  "学びたいだけを保存したスキルから印を外して保存すると、未経験で学びたい無しとして送る",
  [TEAM_A, { ...PAGE, [SAVE]: {} }],
  function* (d) {
    yield* d.toggle("実装 を学びたい");
    yield* d.press("保存");
    d.look();
    yield* d.toggle("実装 を学びたい");
    yield* d.press("保存");
    d.sees(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":2,"wantsToLearn":false},{"skillId":"実装","level":0,"wantsToLearn":false}]}
      - | 山田 | ○一人でできる | 学未経験、学びたい |
      + | 山田 | ○一人でできる | 未経験 |
      - | 学びたい | 0 | 1 |
      + | 学びたい | 0 | 0 |
      - - 実装 実装 のレベル=「空欄: 未経験」▾4 [x] 実装 を学びたい 学びたい
      + - 実装 実装 のレベル=「空欄: 未経験」▾4 [ ] 実装 を学びたい 学びたい
    `);
  },
);

it(
  "応答を待つ間に離れて戻っても、送った値と押せない保存のままで、失敗すると、選んでいないレベルは未記入に戻る",
  [TEAM_A, { ...PAGE, [SAVE]: HELD }],
  function* (d) {
    yield* fillAndSave(d);
    const sending = d.screen();
    yield* d.go(TEAM_B);
    yield* d.go(TEAM_A);
    expect(d.screen()).toEqual(sending);
    d.look();
    yield* d.enter("設計 のレベル");
    yield* d.answer(SAVE, refused("NotAssigned"));
    d.sees(`
      → GET /api/teams/A
      - | 山田 | ◎教えられる | 学未経験、学びたい |
      + | 山田 | ○一人でできる | —未記入 |
      - | 学びたい | 0 | 1 |
      + | 学びたい | 0 | 0 |
      - - 実装 実装 のレベル=「空欄: 未経験」▾4 [x] 実装 を学びたい 学びたい
      - ‹保存›×
      + - 実装 実装 のレベル=「—: 未記入」▾5 [x] 実装 を学びたい 学びたい
      + ‹保存›
      + ⚠ チームに割り当てられた人だけが記入できます
    `);
    d.on(SAVE, {});
    yield* d.toggle("実装 を学びたい");
    yield* d.press("保存");
    d.sends(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":3,"wantsToLearn":false}]}
    `);
  },
);

it(
  "応答を待つ間にほかの端末で記入したスキルは、送った値と一緒に星取表に出す",
  [TEAM_A, { ...PAGE, [SAVE]: HELD }],
  function* (d) {
    yield* d.choose("設計 のレベル", "3");
    yield* d.press("保存");
    d.look();
    yield* d.go(TEAM_B);
    d.on(
      "GET /api/teams/A",
      team({
        levels: {
          u_1: [
            ["設計", 2],
            ["実装", 1],
          ],
        },
      }),
    );
    yield* d.go(TEAM_A);
    expect(d.screen()).toContain(
      "| 山田 | ◎教えられる | △支援があればできる |",
    );
    yield* d.answer(SAVE, {});
    expect(d.screen()).toContain(
      "| 山田 | ◎教えられる | △支援があればできる |",
    );
  },
);

it(
  "別のチームを見ている間に保存が成功すると、戻った時は、取り直しを待つ間も保存した値を出す",
  [TEAM_A, { ...PAGE, [SAVE]: HELD }],
  function* (d) {
    yield* fillAndSave(d);
    d.look();
    yield* d.go(TEAM_B);
    yield* d.answer(SAVE, {});
    d.on("GET /api/teams/A", HELD);
    yield* d.go(TEAM_A);
    d.sees(`
      → GET /api/me
      → GET /api/teams/B
      → GET /api/me
      → GET /api/teams/A
      - ‹保存›×
      + ‹保存›
    `);
  },
);

it(
  "別のチームを見ている間に保存が失敗しても、そのチームには文言を出さず、戻った時は保存の前の画面を出す",
  [TEAM_A, { ...PAGE, [SAVE]: HELD }],
  function* (d) {
    const before = d.screen();
    yield* fillAndSave(d);
    yield* d.go(TEAM_B);
    d.look();
    yield* d.answer(SAVE, refused("NotAssigned"));
    d.sees("→ GET /api/teams/A");
    yield* d.go(TEAM_A);
    expect(d.screen()).toEqual(before);
  },
);

it(
  "保存の失敗を見た後に離れて戻ると、文言も記入した値も消えている",
  [TEAM_A, { ...PAGE, [SAVE]: refused("NotAssigned") }],
  function* (d) {
    const before = d.screen();
    yield* fillAndSave(d);
    yield* d.go(TEAM_B);
    yield* d.go(TEAM_A);
    expect(d.screen()).toEqual(before);
  },
);

it(
  "取り直しの途中で保存が成功すると、もう一度取り直し、先に始めた取得の応答は捨てる",
  [TEAMS, { ...PAGE, [SAVE]: {} }],
  function* (d) {
    yield* d.go(TEAM_A);
    yield* d.go(TEAMS);
    d.on("GET /api/teams/A", HELD);
    yield* d.go(TEAM_A);
    yield* fillAndSave(d);
    d.look();
    yield* d.answer("GET /api/teams/A", team());
    d.sees("");
    yield* d.answer(
      "GET /api/teams/A",
      team({ levels: { u_1: [["設計", 1]] } }),
    );
    d.sees(`
      - | 山田 | ◎教えられる | 学未経験、学びたい |
      + | 山田 | △支援があればできる | —未記入 |
      - | 学びたい | 0 | 1 |
      + | 学びたい | 0 | 0 |
      - - 設計 設計 のレベル=「◎: 教えられる」▾4 [ ] 設計 を学びたい 学びたい
      - - 実装 実装 のレベル=「空欄: 未経験」▾4 [x] 実装 を学びたい 学びたい
      + - 設計 設計 のレベル=「△: 支援があればできる」▾4 [ ] 設計 を学びたい 学びたい
      + - 実装 実装 のレベル=「—: 未記入」▾5 [ ] 実装 を学びたい 学びたい
    `);
  },
);

it(
  "未記入を選び直したスキルが、取り直しで記入済みになると、記入済みの値を出して送る",
  [TEAM_A, { "POST /api/teams/A/skills": {}, [SAVE]: {} }],
  function* (d) {
    yield* d.choose("実装 のレベル", "1");
    yield* d.choose("実装 のレベル", "");
    d.on(
      "GET /api/teams/A",
      team({
        levels: {
          u_1: [
            ["設計", 2],
            ["実装", 3],
          ],
        },
      }),
    );
    yield* d.type("スキル名", "テスト");
    yield* d.press("スキルを足す");
    d.look();
    yield* d.press("保存");
    d.sees(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":2,"wantsToLearn":false},{"skillId":"実装","level":3,"wantsToLearn":false}]}
    `);
  },
);

it(
  "ほかの人がスキルを消した後の保存が失敗すると、スキルを取り直し、書いた値のままもう一度保存できる",
  [TEAM_A, { ...PAGE, [SAVE]: refused("SkillNotFound") }],
  function* (d) {
    yield* d.choose("実装 のレベル", "2");
    d.on("GET /api/teams/A", team({ skills: ["実装"], levels: {} }));
    yield* d.press("保存");
    expect(d.screen()).toContain("⚠ スキルが見つかりません");
    d.on(SAVE, {});
    yield* d.press("保存");
    d.sends(`
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"設計","level":2,"wantsToLearn":false},{"skillId":"実装","level":2,"wantsToLearn":false}]}
      → GET /api/teams/A
      → PUT /api/teams/A/my-levels {"levels":[{"skillId":"実装","level":2,"wantsToLearn":false}]}
    `);
  },
);
