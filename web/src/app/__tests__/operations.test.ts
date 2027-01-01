import { describe, expect } from "vitest";
import type { Sent } from "../../dashboard/mutation";
import {
  BROKEN,
  type Dashboard,
  HELD,
  it,
  MANAGER,
  MEMBERS,
  markedAs,
  refused,
  SESSION_UNVERIFIED_MESSAGE,
  type Steps,
  TEAM_A,
  TEAMS,
} from "./dashboard";

type Operation = {
  readonly name: string;
  readonly at: string;
  readonly fill?: (d: Dashboard) => Steps;
  readonly button: string;
  readonly request: string;
  readonly body?: string;
  readonly question?: string;
  readonly sending: string;
  readonly failed: string;
  readonly refusals: Readonly<Record<string, string>>;
};

const OPERATIONS: Readonly<Record<Sent["_tag"], Operation>> = {
  CreateTeam: {
    name: "チームの作成",
    at: TEAMS,
    *fill(d) {
      yield* d.type("チーム名", "新");
    },
    button: "チームを作る",
    request: "POST /api/teams",
    body: ' {"name":"新"}',
    sending: `
      - チーム名*=「新」 ‹チームを作る›
      + チーム名*=「新」 ‹チームを作る›×
    `,
    failed: "チームを作れませんでした",
    refusals: {
      DuplicateName: "同じ名前がすでにあります",
      InvalidName: "名前は 1〜50 文字で入力してください",
      NotManager: "管理者だけが操作できます",
    },
  },
  SaveMyLevels: {
    name: "自分のレベルの保存",
    at: TEAM_A,
    button: "保存",
    request: "PUT /api/teams/A/my-levels",
    body: ' {"levels":[{"skillId":"設計","level":2,"wantsToLearn":false}]}',
    sending: `
      - ‹保存›
      + ‹保存›×
    `,
    failed: "保存できませんでした",
    refusals: {
      NotAssigned: "チームに割り当てられた人だけが記入できます",
      InvalidLevel: "レベルの値が正しくありません",
    },
  },
  RenameTeam: {
    name: "名前の変更",
    at: TEAM_A,
    *fill(d) {
      yield* d.type("チーム名", "新");
    },
    button: "名前を変える",
    request: "PATCH /api/teams/A",
    body: ' {"name":"新"}',
    sending: `
      - チーム名*=「新」 ‹名前を変える›
      + チーム名*=「新」 ‹名前を変える›×
    `,
    failed: "名前を変えられませんでした",
    refusals: { TeamNotFound: "チームが見つかりません" },
  },
  AddSkill: {
    name: "スキルの追加",
    at: TEAM_A,
    *fill(d) {
      yield* d.type("スキル名", "テスト");
    },
    button: "スキルを足す",
    request: "POST /api/teams/A/skills",
    body: ' {"name":"テスト"}',
    sending: `
      - スキル名*=「テスト」 ‹スキルを足す›
      + スキル名*=「テスト」 ‹スキルを足す›×
    `,
    failed: "スキルを足せませんでした",
    refusals: { DuplicateName: "同じ名前がすでにあります" },
  },
  AssignMember: {
    name: "割り当て",
    at: TEAM_A,
    button: "割り当てる",
    request: "PUT /api/teams/A/assignments/u_4",
    sending: `
      - 割り当てるメンバー=「田中」▾2 ‹割り当てる›
      + 割り当てるメンバー=「田中」▾2 ‹割り当てる›×
    `,
    failed: "割り当てられませんでした",
    refusals: { NotCompanyMember: "事業所のメンバーではありません" },
  },
  RemoveSkill: {
    name: "スキルの削除",
    at: TEAM_A,
    button: "設計 を削除",
    request: "DELETE /api/skills/設計",
    question:
      "スキル「設計」を削除します。このスキルに記入したレベルも消え、元に戻せません。",
    sending: `
      - - 設計 ‹削除: 設計 を削除›
      - - 実装 ‹削除: 実装 を削除›
      + - 設計 ‹削除: 設計 を削除›×
      + - 実装 ‹削除: 実装 を削除›×
    `,
    failed: "スキルを削除できませんでした",
    refusals: { SkillNotFound: "スキルが見つかりません" },
  },
  UnassignMember: {
    name: "割り当てを外すこと",
    at: TEAM_A,
    button: "鈴木 を外す",
    request: "DELETE /api/teams/A/assignments/u_3",
    question:
      "鈴木 をこのチームから外します。このチームに記入したレベルも消え、元に戻せません。",
    sending: `
      - - 山田 ‹外す: 山田 を外す›
      - - 鈴木 ‹外す: 鈴木 を外す›
      + - 山田 ‹外す: 山田 を外す›×
      + - 鈴木 ‹外す: 鈴木 を外す›×
    `,
    failed: "外せませんでした",
    refusals: { TeamNotFound: "チームが見つかりません" },
  },
  DeleteTeam: {
    name: "チームの削除",
    at: TEAM_A,
    button: "チームを削除",
    request: "DELETE /api/teams/A",
    question:
      "「開発」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。",
    sending: `
      - ‹チームを削除›
      + ‹チームを削除›×
    `,
    failed: "チームを削除できませんでした",
    refusals: { TeamNotFound: "チームが見つかりません" },
  },
};

for (const operation of Object.values(OPERATIONS)) {
  const { name, at, fill, button, request, body = "", question } = operation;
  const { sending, failed, refusals } = operation;
  const asked = question === undefined ? "" : `→ 確認「${question}」OK\n`;
  const sends = `${asked}→ ${request}${body}`;

  function* start(d: Dashboard): Steps {
    yield* fill?.(d) ?? [];
    d.look();
    yield* d.press(button);
  }

  describe(name, () => {
    it(
      "応答を待つ間は同じ操作だけが押せず、もう一度押しても送らない",
      [at, { [request]: HELD }],
      function* (d) {
        yield* start(d);
        d.sees(`${sends}${sending}`);
        yield* d.ignored(d.press(button));
        d.sees("");
      },
    );

    it(
      "応答を待つ間に離れて戻っても、送った値を残したまま押せない",
      [at, { [request]: HELD }],
      function* (d) {
        yield* start(d);
        const sending = d.screen();
        yield* d.go(MEMBERS);
        yield* d.go(at);
        expect(d.screen()).toEqual(sending);
      },
    );

    for (const [message, answer] of [
      [failed, BROKEN],
      [SESSION_UNVERIFIED_MESSAGE, refused("SessionUnverified")],
      ...Object.entries(refusals).map(
        ([tag, message]) => [message, refused(tag)] as const,
      ),
    ] as const) {
      it(
        `失敗すると、もう一度押せるまま「${message}」と出し、チームの操作ならそのチームを取り直す`,
        [at, { [request]: answer }],
        function* (d) {
          yield* start(d);
          const refetch = at === TEAM_A ? "\n→ GET /api/teams/A" : "";
          d.sees(`${sends}${refetch}\n+ ⚠ ${message}`);
        },
      );
    }

    it(
      "ログインが切れていると、押せないままにして、今の画面に戻るログインへ移る",
      [at, { [request]: refused("Unauthenticated") }],
      function* (d) {
        yield* start(d);
        d.sees(`${sends}\n→ 移る /auth?callbackUrl=${at}${sending}`);
      },
    );

    it(
      "応答の session の印が違うと、押せないままにして、document を読み直す",
      [
        at,
        {
          "GET /api/me": markedAs("company_a u_1", MANAGER),
          [request]: markedAs("company_b u_1", {}),
        },
      ],
      function* (d) {
        yield* start(d);
        d.sees(`${sends}\n→ 読み直す${sending}`);
      },
    );
  });
}
