import { expect, vi } from "vitest";
import {
  ALL_UNRELEASED,
  bindingAnswering,
  type Evaluate,
  TEST_FLAGS,
} from "./test-feature-flag-registry";
import { it, itAnswers, MEMBER, OWNER, signedInAs } from "./world";
import { COMPANIES } from "./world-lines";

vi.mock("../feature-flag-registry", async () => ({
  FEATURE_FLAG_REGISTRY: (await import("./test-feature-flag-registry"))
    .TEST_FLAG_REGISTRY,
}));

const SEED = `
  A/開発: 設計 実装
  A/開発/u_1: 設計=2
  A/開発/u_2: 設計=3学
  A/営業: 提案
  A/営業/u_2: 提案=1
  B/他社: 設計
  B/他社/u_1: 設計=1
`;

const flagsAnswering = (answer: Evaluate) => bindingAnswering(answer).env;

const releasingPilotPageToCompanyA = flagsAnswering(
  async (flag, _, { companyId }) => ({
    value: flag === "pilot_page" && companyId === COMPANIES.A,
  }),
);

itAnswers(
  SEED,
  `
    OWNER は管理でき、自分の事業所に公開した機能だけが true になる
    OWNER GET /api/me
    200 (0 文) {"userId":"u_1","name":"山田","canManage":true,"releasedFeatures":{"example":false,"pilot_page":true}}

    MEMBER は管理できない
    MEMBER GET /api/me
    200 (0 文) {"userId":"u_1","name":"山田","canManage":false,"releasedFeatures":{"example":false,"pilot_page":true}}

    公開していない事業所には、全ての機能が false になる
    OWNER@B GET /api/me
    200 (0 文) {"userId":"u_1","name":"山田","canManage":true,"releasedFeatures":{"example":false,"pilot_page":false}}

    MEMBER にも、事業所のメンバーの名前 (空白の名前はメールアドレス)・メールアドレス・role だけを返す
    MEMBER GET /api/members
    200 (0 文) {"members":[{"name":"山田","email":"yamada@example.com","role":"MEMBER"},{"name":"鈴木","email":"suzuki@example.com","role":"ADMIN"},{"name":"tanaka@example.com","email":"tanaka@example.com","role":"OWNER"}]}

    管理者の一覧は、自分の事業所の全チームの id と名前だけを 1 文で返す
    OWNER GET /api/teams
    200 (1 文) {"teams":[{"id":"{開発}","name":"開発"},{"id":"{営業}","name":"営業"}]}

    MEMBER の一覧は、割り当てられたチームだけを返す
    MEMBER GET /api/teams
    200 (1 文) {"teams":[{"id":"{開発}","name":"開発"}]}

    星取表は、そのチームの記録と、事業所のメンバーの user id と名前だけを 1 文で返し、大文字の UUID でも開ける
    MEMBER GET /api/teams/{^開発}
    200 (1 文) {"team":{"id":"{開発}","name":"開発","skills":[{"id":"{開発.設計}","name":"設計"},{"id":"{開発.実装}","name":"実装"}],"assignedUserIds":["u_1","u_2"],"levels":[{"userId":"u_1","skillId":"{開発.設計}","level":2,"wantsToLearn":false},{"userId":"u_2","skillId":"{開発.設計}","level":3,"wantsToLearn":true}]},"members":[{"userId":"u_1","name":"山田"},{"userId":"u_2","name":"鈴木"},{"userId":"u_3","name":"tanaka@example.com"}]}

    割り当てられていないチームは、MEMBER には見つからない
    MEMBER GET /api/teams/{営業}
    404 (1 文) {"_tag":"TeamNotFound","teamId":"{営業}"}

    他社のチームは、そこに同じ user id の割り当てがあっても見つからない
    MEMBER GET /api/teams/{他社}
    404 (1 文) {"_tag":"TeamNotFound","teamId":"{他社}"}

    UUID でない id は、文を流さずに見つからない
    OWNER GET /api/teams/not-a-uuid
    404 (0 文) {"_tag":"TeamNotFound","teamId":"not-a-uuid"}
  `,
  releasingPilotPageToCompanyA,
);

itAnswers(
  `
    A/開発:
    B/他社:
    B/他社/u_1:
  `,
  `
    どのチームにも割り当てられていない MEMBER の一覧は空
    MEMBER GET /api/teams
    200 (1 文) {"teams":[]}
  `,
);

itAnswers(
  `
    A/後: 後 先
    A/後/u_2:
    A/後/u_1:
    A/先:
  `,
  `
    チームの一覧は作成の古い順に返す
    OWNER GET /api/teams
    200 (1 文) {"teams":[{"id":"{先}","name":"先"},{"id":"{後}","name":"後"}]}

    星取表のスキルは作成の古い順、割り当ては user id の順に返す
    OWNER GET /api/teams/{後}
    200 (1 文) {"team":{"id":"{後}","name":"後","skills":[{"id":"{後.先}","name":"先"},{"id":"{後.後}","name":"後"}],"assignedUserIds":["u_1","u_2"],"levels":[]},"members":[{"userId":"u_1","name":"山田"},{"userId":"u_2","name":"鈴木"},{"userId":"u_3","name":"tanaka@example.com"}]}
  `,
  {
    setup: ["teams", "skills"].map(
      (table) =>
        `update ${table} set created_at = '2025-01-01' where name = '先'`,
    ),
  },
);

itAnswers(
  SEED,
  `
    割り当てられた人は、自分の行のレベル (未経験の 0 を含む) と学びたいを上書きして足せる
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":0,"wantsToLearn":true},{"skillId":"{開発.実装}","level":3,"wantsToLearn":false}]}
    200 (transaction) {}
    - A/開発/u_1: 設計=2
    + A/開発/u_1: 設計=0学 実装=3

    本文に同僚の user id を足しても、管理者の保存でも、書くのは自分の行だけ
    ADMIN PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":0,"wantsToLearn":false,"userId":"u_2"}]}
    200 (transaction) {}
    - A/開発/u_1: 設計=2
    + A/開発/u_1: 設計=0

    割り当てられた人の空の保存は、何も変えずに成功する
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[]}
    200 (transaction) {}

    割り当てられていない管理者は、空の保存もできない
    ADMIN PUT /api/teams/{営業}/my-levels {"levels":[]}
    403 (transaction) {"_tag":"NotAssigned"}

    割り当てられていない管理者は、見えるチームでも書けない
    ADMIN PUT /api/teams/{営業}/my-levels {"levels":[{"skillId":"{営業.提案}","level":2,"wantsToLearn":false}]}
    403 (transaction) {"_tag":"NotAssigned"}

    割り当てられていないチームには、MEMBER は書けない
    MEMBER PUT /api/teams/{営業}/my-levels {"levels":[{"skillId":"{営業.提案}","level":2,"wantsToLearn":false}]}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{営業}"}

    他社のチームには書けない
    MEMBER PUT /api/teams/{他社}/my-levels {"levels":[{"skillId":"{他社.設計}","level":3,"wantsToLearn":true}]}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}

    UUID でないチームの id は見つからない
    MEMBER PUT /api/teams/not-a-uuid/my-levels {"levels":[]}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"not-a-uuid"}

    ほかのチームのスキルが 1 つでもあれば、どれも保存しない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.実装}","level":2,"wantsToLearn":false},{"skillId":"{営業.提案}","level":2,"wantsToLearn":false}]}
    404 (transaction) {"_tag":"SkillNotFound"}

    他社に自分の行があるスキルを混ぜても見つからないだけで、他社の行は変わらない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{他社.設計}","level":3,"wantsToLearn":true}]}
    404 (transaction) {"_tag":"SkillNotFound"}

    UUID でないスキルの id は見つからない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"x","level":2,"wantsToLearn":false}]}
    404 (transaction) {"_tag":"SkillNotFound"}

    3 を超えるレベルが 1 つでもあれば、どれも保存しない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":1,"wantsToLearn":false},{"skillId":"{開発.実装}","level":4,"wantsToLearn":false}]}
    422 (transaction) {"_tag":"InvalidLevel"}

    整数でないレベルは保存しない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":1.5,"wantsToLearn":false}]}
    422 (transaction) {"_tag":"InvalidLevel"}

    同じスキルが表記の大小を変えて 2 回あれば、保存しない
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":1,"wantsToLearn":false},{"skillId":"{^開発.設計}","level":3,"wantsToLearn":true}]}
    422 (transaction) {"_tag":"InvalidLevel"}

    レベルとスキルの両方が不正なら、レベルの失敗を返す
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"x","level":2,"wantsToLearn":false},{"skillId":"{営業.提案}","level":4,"wantsToLearn":false}]}
    422 (transaction) {"_tag":"InvalidLevel"}

    文字列のレベルは 400
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":"2","wantsToLearn":false}]}
    400 (0 文)

    有限でないレベルは 400
    MEMBER PUT /api/teams/{開発}/my-levels {"levels":[{"skillId":"{開発.設計}","level":1e999,"wantsToLearn":false}]}
    400 (0 文)

    壊れた JSON は 400
    MEMBER PUT /api/teams/{開発}/my-levels {
    400 (0 文)
  `,
);

itAnswers(
  `
    A/X: 設計
    A/X/u_1:
    A/Y: 設計
    A/Y/u_1: 設計=1
  `,
  `
    別のチームに自分の行があるスキルを混ぜて保存しても、その行は変わらない
    MEMBER PUT /api/teams/{X}/my-levels {"levels":[{"skillId":"{Y.設計}","level":3,"wantsToLearn":true}]}
    404 (transaction) {"_tag":"SkillNotFound"}
  `,
);

itAnswers(
  SEED,
  `
    OWNER は、名前の前後の空白を除いてチームを作る
    OWNER POST /api/teams {"name":" 新 "}
    200 (transaction) {"id":"{新}"}
    + A/新:

    同じ事業所に同じ名前のチームは作れない
    ADMIN POST /api/teams {"name":" 開発 "}
    409 (transaction) {"_tag":"DuplicateName"}

    他社と同じ名前のチームは作れる
    ADMIN POST /api/teams {"name":"他社"}
    200 (transaction) {"id":"{他社}"}
    + A/他社:

    空白だけの名前では作れない
    ADMIN POST /api/teams {"name":"   "}
    422 (transaction) {"_tag":"InvalidName"}

    名前が文字列でなければ 400
    ADMIN POST /api/teams {"name":1}
    400 (0 文)

    名前が無ければ 400
    ADMIN POST /api/teams {}
    400 (0 文)

    管理者は、前後の空白を除いた名前に変える
    ADMIN PATCH /api/teams/{営業} {"name":" 新 "}
    200 (transaction) {}
    - A/営業: 提案
    - A/営業/u_2: 提案=1
    + A/新: 提案
    + A/新/u_2: 提案=1

    今と同じ名前には変えられる
    ADMIN PATCH /api/teams/{営業} {"name":"営業"}
    200 (transaction) {}

    同じ事業所の別のチームの名前には変えられない
    ADMIN PATCH /api/teams/{営業} {"name":"開発"}
    409 (transaction) {"_tag":"DuplicateName"}

    空白だけの名前には変えられない
    ADMIN PATCH /api/teams/{営業} {"name":"   "}
    422 (transaction) {"_tag":"InvalidName"}

    他社のチームの名前は変えられない
    ADMIN PATCH /api/teams/{他社} {"name":"新"}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}

    管理者がチームを消すと、そのスキル・割り当て・記入も消え、ほかのチームは残る
    ADMIN DELETE /api/teams/{開発}
    200 (transaction) {}
    - A/開発: 設計 実装
    - A/開発/u_1: 設計=2
    - A/開発/u_2: 設計=3学

    他社のチームは消せない
    ADMIN DELETE /api/teams/{他社}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}

    UUID でないチームは消せない
    ADMIN DELETE /api/teams/x
    404 (transaction) {"_tag":"TeamNotFound","teamId":"x"}
  `,
);

itAnswers(
  SEED,
  `
    管理者は、前後の空白を除いた名前のスキルを足す (別のチームと同じ名前でよい)
    OWNER POST /api/teams/{営業}/skills {"name":" 設計 "}
    200 (transaction) {}
    - A/営業: 提案
    + A/営業: 提案 設計

    同じチームに同じ名前のスキルは足せない
    ADMIN POST /api/teams/{開発}/skills {"name":" 設計 "}
    409 (transaction) {"_tag":"DuplicateName"}

    空白だけの名前のスキルは足せない
    ADMIN POST /api/teams/{開発}/skills {"name":" "}
    422 (transaction) {"_tag":"InvalidName"}

    他社のチームにはスキルを足せない
    ADMIN POST /api/teams/{他社}/skills {"name":"検証"}
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}

    スキルを消すと、そのスキルの記入も消え、ほかのスキルは残る
    ADMIN DELETE /api/skills/{開発.設計}
    200 (transaction) {}
    - A/開発: 設計 実装
    - A/開発/u_1: 設計=2
    - A/開発/u_2: 設計=3学
    + A/開発: 実装
    + A/開発/u_1:
    + A/開発/u_2:

    他社のスキルは消せない
    ADMIN DELETE /api/skills/{他社.設計}
    404 (transaction) {"_tag":"SkillNotFound"}

    UUID でないスキルは消せない
    ADMIN DELETE /api/skills/x
    404 (transaction) {"_tag":"SkillNotFound"}

    管理者は事業所のメンバーを割り当てる
    ADMIN PUT /api/teams/{営業}/assignments/u_3
    200 (transaction) {}
    + A/営業/u_3:

    割り当て済みの人をもう一度割り当てても、何も変わらず成功する
    ADMIN PUT /api/teams/{開発}/assignments/u_2
    200 (transaction) {}

    事業所のメンバー一覧に居ない人は割り当てられない
    ADMIN PUT /api/teams/{開発}/assignments/u_9
    422 (transaction) {"_tag":"NotCompanyMember","userId":"u_9"}

    他社のチームには割り当てられない
    ADMIN PUT /api/teams/{他社}/assignments/u_2
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}

    割り当てを外すと、そのチームのその人の記入だけが消える
    ADMIN DELETE /api/teams/{開発}/assignments/u_2
    200 (transaction) {}
    - A/開発/u_2: 設計=3学

    割り当てていない人を外しても、何も消えずに成功する
    ADMIN DELETE /api/teams/{開発}/assignments/u_3
    200 (transaction) {}

    他社のチームの割り当ては外せない
    ADMIN DELETE /api/teams/{他社}/assignments/u_1
    404 (transaction) {"_tag":"TeamNotFound","teamId":"{他社}"}
  `,
);

for (const [table, line] of [
  ["skills", 'POST /api/teams/{営業}/skills {"name":"設計"}'],
  ["team_assignments", "PUT /api/teams/{営業}/assignments/u_1"],
]) {
  itAnswers(
    SEED,
    `
      ${table} に書く直前にチームが消えると、TeamNotFound にして行を残さない
      OWNER ${line}
      404 (transaction) {"_tag":"TeamNotFound","teamId":"{営業}"}
    `,
    {
      setup: [
        "create function delete_team_first() returns trigger language plpgsql as $$ begin delete from teams where id = new.team_id; return new; end $$",
        `create trigger delete_team_first before insert on ${table} for each row execute function delete_team_first()`,
      ],
    },
  );
}

const flags = bindingAnswering(async () => ({ value: true }));

it(
  "/api/me のほかの endpoint は、機能を評価しない",
  SEED,
  async (w) => {
    for (const line of [
      "GET /api/teams",
      "GET /api/teams/{開発}",
      "GET /api/members",
      'PUT /api/teams/{開発}/my-levels {"levels":[]}',
      'POST /api/teams {"name":"新"}',
      'PATCH /api/teams/{営業} {"name":"改"}',
      'POST /api/teams/{開発}/skills {"name":"検証"}',
      "DELETE /api/skills/{開発.実装}",
      "PUT /api/teams/{開発}/assignments/u_3",
      "DELETE /api/teams/{開発}/assignments/u_3",
      "DELETE /api/teams/{営業}",
    ]) {
      expect((await w.respond(OWNER, line)).status).toBe(200);
    }

    expect(flags.getBooleanDetails).not.toHaveBeenCalled();
  },
  flags.env,
);

it(
  "機能の評価に失敗しても全て false で 200 を返し、機能ごとの warning を原因と一緒に console.warn だけに出す",
  SEED,
  async (w) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await w.respond(OWNER, "GET /api/me");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      releasedFeatures: ALL_UNRELEASED,
    });
    expect(warn.mock.calls).toEqual(
      TEST_FLAGS.map((flag) => [
        expect.stringMatching(new RegExp(`"${flag}".*flagship is down`)),
      ]),
    );
    expect(log).not.toHaveBeenCalled();
  },
  flagsAnswering(() => Promise.reject(new Error("flagship is down"))),
);

const membersWith = (name: string, email: unknown) =>
  signedInAs("MEMBER", "A", [
    { userId: "u_2", name, email: email as string, role: "MEMBER" },
  ]);

it(
  "メンバーの名前は前後の空白を除いて返し、契約の形にできないメンバーは本文の無い 500 にして 1 回報告する",
  SEED,
  async (w) => {
    const trimmed = membersWith(" 山田 ", "taro@example.com");
    const listed = await w.respond(trimmed, "GET /api/members");

    expect(await listed.json()).toMatchObject({ members: [{ name: "山田" }] });
    expect(
      await w.outcomeOf(membersWith("山田", 1), "GET /api/members"),
    ).toMatch(/^500 \(0 文\)\n報告 [^\n]*$/);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        _tag: "HttpApiSchemaError",
        kind: "Body",
        cause: expect.objectContaining({
          message: expect.stringContaining("email"),
        }),
      }),
    );
  },
);

const save = (count: number) => {
  const entry = { skillId: "{開発.設計}", level: 2, wantsToLearn: false };
  const levels = Array(count).fill(entry);
  return `PUT /api/teams/{開発}/my-levels ${JSON.stringify({ levels })}`;
};

it(
  "レベルの保存は、上限を超える件数なら 400、JSON でない Content-Type なら 415 にして、何も書かない",
  SEED,
  async (w) => {
    const text = { "Content-Type": "text/plain" };

    expect([
      await w.outcomeOf(MEMBER, save(1000)),
      await w.outcomeOf(MEMBER, save(1001)),
      await w.outcomeOf(MEMBER, save(1), text),
    ]).toEqual([
      '422 (transaction) {"_tag":"InvalidLevel"}',
      "400 (0 文)",
      "415 (0 文) Unsupported content-type: text/plain",
    ]);
  },
);

it(
  "行を書く権限が無いという DB の失敗は、見つからないにせず 500 にする",
  SEED,
  async (w) => {
    await w.runSql("REVOKE INSERT, UPDATE ON member_skills FROM taimei_app");

    const outcome = await w.outcomeOf(MEMBER, save(1));

    expect(outcome.split("\n報告 ")[0]).toBe("500 (transaction)");
    expect(outcome).toContain("\n報告 Error: Failed query");
  },
);

it(
  "チームとスキルの名前は、前後の空白を除いて 50 文字まで",
  SEED,
  async (w) => {
    for (const path of ["/api/teams", "/api/teams/{開発}/skills"]) {
      const statusWith = async (length: number) => {
        const name = `  ${"あ".repeat(length)}  `;
        const line = `POST ${path} ${JSON.stringify({ name })}`;
        return (await w.respond(OWNER, line)).status;
      };

      expect([await statusWith(51), await statusWith(50)]).toEqual([422, 200]);
    }
  },
);
