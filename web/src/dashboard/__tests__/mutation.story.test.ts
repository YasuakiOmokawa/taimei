import { Effect, Layer, ManagedRuntime, Option } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkillId } from "../../../../db/ids";
import { SESSION_HEADER } from "../../../../src/spa-contract";
import { SpaHttpClient } from "../../shared/spa-http-client";
import { ChangedByMutation } from "../changed-by-mutation";
import * as Mutation from "../mutation";

const ORIGIN = "https://app.example.com";
const CREATED_TEAM_ID = "00000000-0000-4000-8000-0000000000cc";
const TEAM_ID = "00000000-0000-4000-8000-0000000000aa";
const SKILL_ID = SkillId.make("00000000-0000-4000-8000-000000000a01");
const MY_USER_ID = "u_1";
const ENTRIES = [{ skillId: SKILL_ID, level: 2 as const, wantsToLearn: true }];

const startClient = () =>
  ManagedRuntime.make(
    Mutation.layer.pipe(Layer.provide(SpaHttpClient.layer(ORIGIN))),
  );

const run = (sent: Mutation.Sent, runtime = startClient()) =>
  runtime.runPromise(
    Effect.flatMap(
      Effect.fromOption(Mutation.submit(Mutation.init(), sent)),
      ({ command }) => command.effect,
    ),
  );

const create = (name: string, runtime = startClient()) =>
  run(Mutation.Sent.CreateTeam({ name }), runtime);

const myLevels = (teamId = TEAM_ID) =>
  Mutation.Sent.SaveMyLevels({
    teamId,
    myUserId: MY_USER_ID,
    entries: ENTRIES,
  });

const save = (teamId = TEAM_ID, runtime = startClient()) =>
  run(myLevels(teamId), runtime);

const replyWith = (body: unknown, init_?: ResponseInit) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json(body, init_),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

const jsonOf = (body: RequestInit["body"]): unknown =>
  JSON.parse(
    body instanceof Uint8Array ? new TextDecoder().decode(body) : String(body),
  );

const rejected = (rejection: string) =>
  Mutation.Outcome.Failed({ message: rejection });

afterEach(() => {
  vi.unstubAllGlobals();
});

const answerConfirmation = (isConfirmed: boolean) => {
  const confirm = vi.fn((_message: string) => isConfirmed);
  vi.stubGlobal("window", { confirm });
  return confirm;
};

const CONFIRMATION = "消します。";

const SESSION_UNVERIFIED_MESSAGE =
  "ログインの状態を確かめられませんでした。時間をおいてもう一度お試しください";

const rename = (teamId = TEAM_ID) =>
  Mutation.Sent.RenameTeam({ teamId, name: "営業" });
const addSkill = (teamId = TEAM_ID) =>
  Mutation.Sent.AddSkill({ teamId, name: "テスト" });
const assign = (teamId = TEAM_ID, userId = "u_4") =>
  Mutation.Sent.AssignMember({ teamId, userId });
const removeSkill = (skillId: string = SKILL_ID) =>
  Mutation.Sent.RemoveSkill({
    teamId: TEAM_ID,
    skillId,
    confirmation: CONFIRMATION,
  });
const unassign = (teamId = TEAM_ID, userId = "u_3") =>
  Mutation.Sent.UnassignMember({
    teamId,
    userId,
    confirmation: CONFIRMATION,
  });
const deleteTeam = (teamId = TEAM_ID) =>
  Mutation.Sent.DeleteTeam({
    teamId,
    confirmation: CONFIRMATION,
  });

const teamChanged = Mutation.Outcome.Succeeded({
  changed: ChangedByMutation.Team({ teamId: TEAM_ID }),
});

describe("チームの作成の Command", () => {
  it("成功すると、応答の id のチームを作ったことを返す", async () => {
    replyWith({ id: CREATED_TEAM_ID });

    await expect(create("開発")).resolves.toEqual(
      Mutation.Outcome.Succeeded({
        changed: ChangedByMutation.TeamCreated({ teamId: CREATED_TEAM_ID }),
      }),
    );
  });

  it.each([
    [
      "契約の失敗 (名前の重複)",
      { _tag: "DuplicateName" },
      409,
      "同じ名前がすでにあります",
    ],
    ["契約の外の失敗", {}, 500, "チームを作れませんでした"],
  ])("%s は、その文言の失敗を返す", async (_, body, status, rejection) => {
    replyWith(body, { status });

    await expect(create("開発")).resolves.toEqual(rejected(rejection));
  });

  it("同じ endpoint の更新を 2 つの画面の部品から同時に流しても、互いを中断せず、それぞれの結果で解決する", async () => {
    const posts: Array<PromiseWithResolvers<Response>> = [];
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      const post = Promise.withResolvers<Response>();
      posts.push(post);
      return post.promise;
    });
    vi.stubGlobal("fetch", fetch);

    const runtime = startClient();
    const settled = Promise.all([
      create("開発", runtime),
      create("営業", runtime),
    ]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    posts[0]?.resolve(Response.json({ id: "t_a" }));
    posts[1]?.resolve(Response.json({ id: "t_b" }));

    expect(await settled).toEqual(
      ["t_a", "t_b"].map((teamId) =>
        Mutation.Outcome.Succeeded({
          changed: ChangedByMutation.TeamCreated({ teamId }),
        }),
      ),
    );
  });
});

describe("自分のレベルの保存の Command", () => {
  it("成功すると、そのチームの自分のレベルを送った値に変えたことを返す", async () => {
    replyWith({});

    await expect(save()).resolves.toEqual(
      Mutation.Outcome.Succeeded({
        changed: ChangedByMutation.MyLevels({
          teamId: TEAM_ID,
          myUserId: MY_USER_ID,
          entries: ENTRIES,
        }),
      }),
    );
  });

  it("保存は、送った値を body の levels に入れて PUT する", async () => {
    const fetch = replyWith({});

    await save();

    const [input, init_] = fetch.mock.calls[0] ?? [];
    expect(init_?.method).toBe("PUT");
    expect(String(input)).toBe(`${ORIGIN}/api/teams/${TEAM_ID}/my-levels`);
    expect(jsonOf(init_?.body)).toEqual({ levels: ENTRIES });
  });

  it("保存は path の param を escape して path に入れる", async () => {
    const fetch = replyWith({});

    await save("a/b?c");

    expect(new URL(String(fetch.mock.calls[0]?.[0])).pathname).toBe(
      "/api/teams/a%2Fb%3Fc/my-levels",
    );
  });

  it.each([
    [
      "契約の失敗 (割り当てられていない)",
      { _tag: "NotAssigned" },
      403,
      "チームに割り当てられた人だけが記入できます",
    ],
    ["契約の外の失敗", {}, 500, "保存できませんでした"],
  ])("%s は、その文言の失敗を返す", async (_, body, status, rejection) => {
    replyWith(body, { status });

    await expect(save()).resolves.toEqual(rejected(rejection));
  });
});

describe("チームの管理の Command", () => {
  it.each([
    [
      "名前の変更",
      () => rename(),
      "PATCH",
      `/api/teams/${TEAM_ID}`,
      { name: "営業" },
    ],
    [
      "スキルの追加",
      () => addSkill(),
      "POST",
      `/api/teams/${TEAM_ID}/skills`,
      { name: "テスト" },
    ],
    [
      "割り当て",
      () => assign(),
      "PUT",
      `/api/teams/${TEAM_ID}/assignments/u_4`,
      undefined,
    ],
    [
      "スキルの削除",
      () => removeSkill(),
      "DELETE",
      `/api/skills/${SKILL_ID}`,
      undefined,
    ],
    [
      "外すこと",
      () => unassign(),
      "DELETE",
      `/api/teams/${TEAM_ID}/assignments/u_3`,
      undefined,
    ],
  ] as const)(
    "%s は、その endpoint に送り、成功するとそのチームを変えたことを返す",
    async (_, command, method, path, body) => {
      answerConfirmation(true);
      const fetch = replyWith({});

      await expect(run(command())).resolves.toEqual(teamChanged);

      const [input, init_] = fetch.mock.calls[0] ?? [];
      expect(init_?.method).toBe(method);
      expect(new URL(String(input)).pathname).toBe(path);
      if (body !== undefined) {
        expect(jsonOf(init_?.body)).toEqual(body);
      }
    },
  );

  it("チームの削除は DELETE を送り、成功するとそのチームを消したことを返す", async () => {
    const confirm = answerConfirmation(true);
    const fetch = replyWith({});

    await expect(run(deleteTeam())).resolves.toEqual(
      Mutation.Outcome.Succeeded({
        changed: ChangedByMutation.TeamDeleted({ teamId: TEAM_ID }),
      }),
    );
    expect(confirm).toHaveBeenCalledWith(CONFIRMATION);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe("DELETE");
  });

  it.each([
    ["スキルの削除", () => removeSkill()],
    ["外すこと", () => unassign()],
    ["チームの削除", () => deleteTeam()],
  ])(
    "%s は確認を取り消すと、要求を送らず、取り消したことを返す",
    async (_, command) => {
      answerConfirmation(false);
      const fetch = replyWith({});

      await expect(run(command())).resolves.toEqual(
        Mutation.Outcome.Canceled(),
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "名前の変更",
      () => rename(),
      { _tag: "DuplicateName" },
      409,
      "同じ名前がすでにあります",
    ],
    ["名前の変更", () => rename(), {}, 500, "名前を変えられませんでした"],
    ["スキルの追加", () => addSkill(), {}, 500, "スキルを足せませんでした"],
    [
      "割り当て",
      () => assign(),
      { _tag: "NotCompanyMember", userId: "u_4" },
      422,
      "事業所のメンバーではありません",
    ],
    ["割り当て", () => assign(), {}, 500, "割り当てられませんでした"],
    [
      "スキルの削除",
      () => removeSkill(),
      {},
      500,
      "スキルを削除できませんでした",
    ],
    ["外すこと", () => unassign(), {}, 500, "外せませんでした"],
    [
      "チームの削除",
      () => deleteTeam(),
      {},
      500,
      "チームを削除できませんでした",
    ],
  ])(
    "%s の失敗 (%j) は、その文言の失敗を返す",
    async (_, command, body, status, rejection) => {
      answerConfirmation(true);
      replyWith(body, { status });

      await expect(run(command())).resolves.toEqual(rejected(rejection));
    },
  );

  it.each([
    ["名前の変更", () => rename("../members"), "/api/teams/..%2Fmembers"],
    ["削除", () => deleteTeam("../members"), "/api/teams/..%2Fmembers"],
    [
      "スキルの追加",
      () => addSkill("../members"),
      "/api/teams/..%2Fmembers/skills",
    ],
    ["スキルの削除", () => removeSkill("../me"), "/api/skills/..%2Fme"],
    [
      "割り当て",
      () => assign("../members", "a/b"),
      "/api/teams/..%2Fmembers/assignments/a%2Fb",
    ],
    [
      "外す",
      () => unassign("../members", "a/b"),
      "/api/teams/..%2Fmembers/assignments/a%2Fb",
    ],
  ])(
    "%s は path の param を escape して path に入れる",
    async (_, command, path) => {
      answerConfirmation(true);
      const fetch = replyWith({});

      await run(command());

      expect(new URL(String(fetch.mock.calls[0]?.[0])).pathname).toBe(path);
    },
  );
});

const SEND_BY_COMMAND: Record<
  Mutation.Sent["_tag"],
  (runtime: ReturnType<typeof startClient>) => Promise<Mutation.Outcome>
> = {
  CreateTeam: (runtime) => create("開発", runtime),
  SaveMyLevels: (runtime) => save(TEAM_ID, runtime),
  RenameTeam: (runtime) => run(rename(), runtime),
  AddSkill: (runtime) => run(addSkill(), runtime),
  AssignMember: (runtime) => run(assign(), runtime),
  RemoveSkill: (runtime) => run(removeSkill(), runtime),
  UnassignMember: (runtime) => run(unassign(), runtime),
  DeleteTeam: (runtime) => run(deleteTeam(), runtime),
};

describe.each(Object.entries(SEND_BY_COMMAND))(
  "どの更新の Command も (%s)",
  (_, send) => {
    beforeEach(() => {
      answerConfirmation(true);
    });

    it("401 は、ログインが要ることを返す", async () => {
      replyWith({ _tag: "Unauthenticated" }, { status: 401 });

      await expect(send(startClient())).resolves.toEqual(
        Mutation.Outcome.RequiredSignIn(),
      );
    });

    it("503 SessionUnverified は、ログインの画面へ移さず、確かめられなかった文言で失敗を返す", async () => {
      replyWith({ _tag: "SessionUnverified" }, { status: 503 });

      await expect(send(startClient())).resolves.toEqual(
        rejected(SESSION_UNVERIFIED_MESSAGE),
      );
    });

    it("応答の session の印が最初の応答と違うと、session が変わったことを返す", async () => {
      const marked = startClient();
      const marks = ["company_a u_1", "company_b u_1"];
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json(
            { id: CREATED_TEAM_ID },
            { headers: { [SESSION_HEADER]: marks.shift() ?? "" } },
          ),
        ),
      );
      await send(marked);

      await expect(send(marked)).resolves.toEqual(
        Mutation.Outcome.ChangedSession(),
      );
    });
  },
);

describe("更新の状態", () => {
  const deletion = deleteTeam();
  const submitted = (model: Mutation.Model, sent: Mutation.Sent = deletion) =>
    Option.getOrThrow(Mutation.submit(model, sent)).model;
  const settledAs = (model: Mutation.Model, outcome: Mutation.Outcome) =>
    Mutation.settle<{ model: Mutation.Model; reflected: unknown }>(
      model,
      outcome,
      {
        onChanged: (next, changed) => ({ model: next, reflected: changed }),
        onUnchanged: (next) => ({ model: next, reflected: "変わらない" }),
        onRequiredSignIn: (next) => ({
          model: next,
          reflected: "ログインへ送る",
        }),
        onChangedSession: (next) => ({ model: next, reflected: "読み直す" }),
      },
    );

  it("送信中は、次の更新を始めない", () => {
    expect(Mutation.submit(submitted(Mutation.init()), deletion)).toEqual(
      Option.none(),
    );
  });

  it("成功すると送信前に戻り、何を変えたかを渡す", () => {
    const changed = ChangedByMutation.TeamDeleted({ teamId: TEAM_ID });

    expect(
      settledAs(
        submitted(Mutation.init()),
        Mutation.Outcome.Succeeded({ changed }),
      ),
    ).toEqual({ model: Mutation.init(), reflected: changed });
  });

  it("失敗すると、文言を持つ状態になり、また送れる", () => {
    const { model, reflected } = settledAs(
      submitted(Mutation.init()),
      Mutation.Outcome.Failed({ message: "削除できません" }),
    );

    expect({ model, reflected }).toEqual({
      model: Mutation.Model.Rejected({ message: "削除できません" }),
      reflected: "変わらない",
    });
    expect(Option.isSome(Mutation.submit(model, deletion))).toBe(true);
  });

  it.each([
    ["送信前", Mutation.init()],
    ["失敗", Mutation.Model.Rejected({ message: "削除できません" })],
  ])("確認を取り消すと、送る前の状態 (%s) に戻る", (_, before) => {
    expect(settledAs(submitted(before), Mutation.Outcome.Canceled())).toEqual({
      model: before,
      reflected: "変わらない",
    });
  });

  it.each([
    ["ログインが要る", Mutation.Outcome.RequiredSignIn(), "ログインへ送る"],
    ["session が変わった", Mutation.Outcome.ChangedSession(), "読み直す"],
  ])(
    "%s 時は、document を離れるまで送信中のままにする",
    (_, outcome, reflected) => {
      const model = submitted(Mutation.init());

      expect(settledAs(model, outcome)).toEqual({ model, reflected });
    },
  );

  it("保存の送信中だけ、送ったレベルを読める", () => {
    expect(
      [
        submitted(Mutation.init(), myLevels()),
        submitted(Mutation.init()),
        Mutation.init(),
      ].map(Mutation.sentLevelsOf),
    ).toEqual([Option.some(ENTRIES), Option.none(), Option.none()]);
  });
});
