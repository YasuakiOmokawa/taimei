import { Schema, SchemaAST } from "effect";
import { HttpApi } from "effect/http-api";
import { DatabaseError } from "pg";
import { expect, test, vi } from "vitest";
import { readWranglerConfig } from "@/infra/wrangler-config";
import { dbInRollback } from "@/src/services/__tests__/db/test-db";
import { WORKER_VERSION } from "@/src/services/__tests__/request";
import {
  Authenticated,
  Me,
  OperationFailure,
  SpaApi,
} from "@/src/spa-contract";
import { SessionVerdict } from "../auth";
import { AUTH_PATHS } from "../auth-paths";
import { sessionAnswerOf } from "./fake-auth-host";
import { testEnv } from "./test-env";
import { appFor, it, MEMBER, OWNER, signedInAs, type World } from "./world";
import { COMPANIES } from "./world-lines";

const ORIGIN = "http://app.example";
const COOKIE = { Cookie: "cookie-the-fake-session-does-not-read" };
const SESSION_HEADER = "x-taimei-session";
const MARK = `${COMPANIES.A} u_1 ${WORKER_VERSION}`;
const SEED = `
  A/開発: 設計
  A/開発/u_1: 設計=2
`;

const PUBLIC_ROUTES = Object.values(AUTH_PATHS).map((path) => `GET ${path}`);
const appRoutes = appFor(async () => OWNER).routes.map(
  ({ method, path }) => `${method} ${path}`,
);
const apiRoutes = [...new Set(appRoutes)].filter(
  (route) => ![...PUBLIC_ROUTES, "ALL /*"].includes(route),
);

const filled = (route: string) =>
  route
    .replace(":teamId", "{開発}")
    .replace(":skillId", "{開発.設計}")
    .replace(":userId", "u_1");

const request = (
  path: string,
  init: RequestInit,
  verdict: SessionVerdict = SessionVerdict.NotSignedIn(),
) => appFor(async () => verdict).request(`${ORIGIN}${path}`, init, testEnv());

test("Worker は画面が link を張る /auth の path を全部受け、ほかの route は、契約の 12 本の endpoint だけである", () => {
  expect(appRoutes).toEqual(expect.arrayContaining(PUBLIC_ROUTES));
  expect(apiRoutes.toSorted()).toEqual([
    "DELETE /api/skills/:skillId",
    "DELETE /api/teams/:teamId",
    "DELETE /api/teams/:teamId/assignments/:userId",
    "GET /api/me",
    "GET /api/members",
    "GET /api/teams",
    "GET /api/teams/:teamId",
    "PATCH /api/teams/:teamId",
    "POST /api/teams",
    "POST /api/teams/:teamId/skills",
    "PUT /api/teams/:teamId/assignments/:userId",
    "PUT /api/teams/:teamId/my-levels",
  ]);
});

const answersOfAll = async (
  w: World,
  verdict: SessionVerdict,
  markOfPage: string,
) => {
  const answers = new Set<string>();
  for (const route of apiRoutes) {
    const sent = { [SESSION_HEADER]: markOfPage };
    const response = await w.respond(verdict, filled(route), sent);
    const mark = response.headers.get(SESSION_HEADER);
    answers.add(`${response.status} ${await response.text()} ${mark}`);
  }
  return [...answers];
};

it(
  "session や事業所が無ければ、ページの印があっても全ての endpoint が 401 で、印を付けず、報告しない",
  SEED,
  async (w) => {
    const withoutCompany = SessionVerdict.SignedIn({
      answer: { ...sessionAnswerOf(COMPANIES.A), currentCompany: null },
    });

    for (const verdict of [SessionVerdict.NotSignedIn(), withoutCompany]) {
      expect(await answersOfAll(w, verdict, MARK)).toEqual([
        '401 {"_tag":"Unauthenticated"} null',
      ]);
    }
    expect(console.error).not.toHaveBeenCalled();
  },
);

it(
  "session を確かめられなければ全ての endpoint が 503 で、印を付けず、原因を cause に持つ Error を要求ごとに 1 回報告する",
  SEED,
  async (w) => {
    const cause = new Error("taimei-auth unavailable");
    const verdict = SessionVerdict.Unverified({ cause });

    expect(await answersOfAll(w, verdict, MARK)).toEqual([
      '503 {"_tag":"SessionUnverified"} null',
    ]);
    expect(vi.mocked(console.error).mock.calls).toEqual(
      apiRoutes.map(() => [
        new Error("taimei-auth で session を確かめられなかった", { cause }),
      ]),
    );
  },
);

it(
  "ページの印が今の session と違えば (事業所の切り替え・別の user・deploy の前のタブ)、DB に触れずに 409 を返し、今の印を付ける",
  SEED,
  async (w) => {
    for (const markOfPage of [
      `${COMPANIES.B} u_1 v1`,
      `${COMPANIES.A} u_2 v1`,
      `${COMPANIES.A} u_1 v0`,
    ]) {
      expect(await answersOfAll(w, OWNER, markOfPage)).toEqual([
        `409 {"_tag":"SessionChanged"} ${MARK}`,
      ]);
    }
    expect(w.execute).not.toHaveBeenCalled();
    expect(w.transaction).not.toHaveBeenCalled();
  },
);

it(
  "印が無いか同じなら処理して、事業所と user と Worker の version の印を、失敗の応答にも付ける",
  SEED,
  async (w) => {
    for (const sent of [undefined, { [SESSION_HEADER]: MARK }]) {
      for (const [line, status] of [
        ["GET /api/me", 200],
        ["GET /api/teams", 200],
        ["GET /api/teams/x", 404],
      ] as const) {
        const response = await w.respond(OWNER, line, sent);

        expect(response.status).toBe(status);
        expect(response.headers.get(SESSION_HEADER)).toBe(MARK);
      }
    }
  },
);

test("要求ごとに auth ホストへ session を 1 回だけ問い合わせ、env と Cookie header をそのまま渡す", async () => {
  const env = testEnv();
  const sessionOf = vi.fn(async () => OWNER);

  await appFor(sessionOf).request(
    `${ORIGIN}/api/members`,
    { headers: COOKIE },
    env,
  );

  expect(sessionOf).toHaveBeenCalledExactlyOnceWith(env, COOKIE.Cookie);
});

it(
  "管理者だけの 7 本は、MEMBER に NotManager の 403 を返し、transaction も開かず何も変えない",
  SEED,
  async (w) => {
    const refused: string[] = [];
    for (const route of apiRoutes) {
      const body = /^(POST|PATCH)/.test(route) ? ' {"name":"改"}' : "";
      const outcome = await w.outcomeOf(MEMBER, `${filled(route)}${body}`);
      if (outcome === '403 (0 文) {"_tag":"NotManager"}') {
        refused.push(route);
      }
    }

    expect(refused.toSorted()).toEqual([
      "DELETE /api/skills/:skillId",
      "DELETE /api/teams/:teamId",
      "DELETE /api/teams/:teamId/assignments/:userId",
      "PATCH /api/teams/:teamId",
      "POST /api/teams",
      "POST /api/teams/:teamId/skills",
      "PUT /api/teams/:teamId/assignments/:userId",
    ]);
  },
);

const paths = [...PUBLIC_ROUTES, ...apiRoutes].map(
  (route) => route.split(" ")[1]?.replace(/:[^/]+/g, "x") ?? "",
);
const FORM = "application/x-www-form-urlencoded";
const formRequest = (
  origin: string,
  path: string,
  method = "POST",
  type = FORM,
) =>
  request(path, {
    method,
    headers: { Origin: origin, "Content-Type": type },
    body: "x",
  });

test("別の origin からの form の書き込みは、どの path も 403 で報告せず、同じ origin からは CSRF で止めない", async () => {
  const consoleError = vi.spyOn(console, "error");
  const evil = "https://evil.example";
  const forms = paths.flatMap((path) =>
    ["POST", "PUT", "PATCH", "DELETE"].flatMap((method) =>
      [FORM, "multipart/form-data", "text/plain"].map((type) =>
        formRequest(evil, path, method, type),
      ),
    ),
  );

  const statuses = (await Promise.all(forms)).map(({ status }) => status);

  expect(new Set(statuses)).toEqual(new Set([403]));
  expect((await formRequest(ORIGIN, "/api/teams")).status).toBe(401);
  expect(consoleError).not.toHaveBeenCalled();
});

test("別の origin の preflight にも GET にも Access-Control-Allow-Origin を付けない", async () => {
  const headers = {
    ...COOKIE,
    Origin: "https://evil.example",
    "Access-Control-Request-Method": "POST",
  };
  const preflights = paths.map((path) =>
    request(path, { method: "OPTIONS", headers }, OWNER),
  );
  const read = await request("/api/me", { headers }, OWNER);

  expect(read.status).toBe(200);
  expect(
    [...(await Promise.all(preflights)), read].filter((response) =>
      response.headers.has("Access-Control-Allow-Origin"),
    ),
  ).toEqual([]);
});

test("session があっても、契約に無い /api の path と本番以外の /dev-home は 404", async () => {
  for (const path of ["/api/unknown", "/dev-home"]) {
    expect((await request(path, { headers: COOKIE }, OWNER)).status).toBe(404);
  }
});

const failedQuery = (cause: Error) => new Error("Failed query", { cause });
const expectEmpty500 = async (response: Response) =>
  expect([response.status, await response.text()]).toEqual([500, ""]);
const storedList = async (w: World) =>
  w.env.COMPANY_TEAM_LIST.getByName(COMPANIES.A).read(WORKER_VERSION);

it(
  "読み取りの DB の失敗・関数の値が schema に合わない・本体の例外は、本文の無い 500 にして原因を 1 回報告し、DO に置かない",
  SEED,
  async (w) => {
    const unreachable = failedQuery(new Error("connect ECONNREFUSED"));
    const refused = failedQuery(new DatabaseError("no function", 0, "error"));
    const outsideSchema = { rows: [{ result: { id: "x", name: "開発" } }] };

    for (const [arrange, reported] of [
      [() => w.execute.mockRejectedValue(unreachable), unreachable],
      [() => w.execute.mockRejectedValue(refused), refused],
      [
        () => w.execute.mockResolvedValue(undefined as never),
        expect.any(TypeError),
      ],
      [
        () => w.execute.mockResolvedValue(outsideSchema as never),
        expect.objectContaining({ _tag: "SchemaError" }),
      ],
    ] as const) {
      arrange();
      for (const line of ["GET /api/teams", "GET /api/teams/{開発}"]) {
        vi.mocked(console.error).mockClear();

        await expectEmpty500(await w.respond(OWNER, line));
        expect(console.error).toHaveBeenCalledExactlyOnceWith(reported);
      }
    }
    expect(await storedList(w)).toBeUndefined();
  },
);

it(
  "管理者の書き込みの transaction が DB を通らずに失敗したら (commit したか分からない)、500 にして DO の一覧を消す",
  SEED,
  async (w) => {
    await w.respond(OWNER, "GET /api/teams");
    const cause = failedQuery(new Error("connect ECONNREFUSED"));
    w.transaction.mockRejectedValue(cause);

    await expectEmpty500(
      await w.respond(OWNER, 'POST /api/teams {"name":"新"}'),
    );

    expect(console.error).toHaveBeenCalledExactlyOnceWith(cause);
    expect(await storedList(w)).toBeUndefined();
  },
);

it("処理の途中で client が切った要求は報告しない", SEED, async (w) => {
  const abort = new AbortController();
  w.execute.mockImplementation(() => {
    abort.abort();
    return new Promise(() => {}) as never;
  });

  await w
    .respond(OWNER, "GET /api/teams", {}, abort.signal)
    .catch(() => undefined);

  expect(w.execute).toHaveBeenCalledOnce();
  expect(console.error).not.toHaveBeenCalled();
});

const { transaction } = dbInRollback;

it(
  "書き込みの途中で client が切っても、commit と DO の一覧の置き直しを済ませる",
  SEED,
  async (w) => {
    await w.respond(OWNER, "GET /api/teams");
    const abort = new AbortController();
    w.transaction.mockImplementationOnce((run) =>
      transaction((tx) => {
        abort.abort();
        return run(tx);
      }),
    );

    await w
      .respond(OWNER, 'POST /api/teams {"name":"新"}', {}, abort.signal)
      .catch(() => undefined);

    await vi.waitFor(async () =>
      expect(
        (await storedList(w))?.teams.map(({ name }) => name).toSorted(),
      ).toEqual(["新", "開発"]),
    );
    expect(abort.signal.aborted).toBe(true);
  },
);

it(
  "並行する要求は、それぞれの session の事業所だけを読み書きする",
  `${SEED}
  B/他社: 設計`,
  async (w) => {
    const asB = signedInAs("OWNER", "B");
    const bodiesOf = async (line: string) =>
      Promise.all(
        [OWNER, asB, OWNER, asB].map(async (session) =>
          (await w.respond(session, line)).text(),
        ),
      );
    const namesIn = (body: string) =>
      [...body.matchAll(/"name":"([^"]*)"/g)].map(([, name]) => name);

    expect((await bodiesOf("GET /api/teams")).map(namesIn)).toEqual([
      ["開発"],
      ["他社"],
      ["開発"],
      ["他社"],
    ]);
    const matrices = await bodiesOf("GET /api/teams/{他社}");
    expect(matrices.map((body) => body.includes("TeamNotFound"))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    await Promise.all(
      [OWNER, asB].map((session) =>
        w.respond(session, 'POST /api/teams {"name":"新"}'),
      ),
    );
    expect((await bodiesOf("GET /api/teams")).map(namesIn)).toEqual([
      ["開発", "新"],
      ["他社", "新"],
      ["開発", "新"],
      ["他社", "新"],
    ]);
  },
);

it(
  "一覧に出るチームは、どの role とどの割り当てでも、開けるチームとちょうど同じ",
  `
    A/開発:
    A/営業:
    A/営業/u_2:
  `,
  async (w) => {
    const shown: string[] = [];
    for (const assigned of [[], ["開発"], ["営業"], ["開発", "営業"]]) {
      await w.runSql("delete from team_assignments where user_id = 'u_1'");
      for (const name of assigned) {
        await w.runSql(
          `insert into team_assignments (company_id, team_id, user_id) select company_id, id, 'u_1' from teams where name = '${name}'`,
        );
      }
      for (const role of ["OWNER", "ADMIN", "MEMBER"] as const) {
        const session = signedInAs(role);
        await w.env.COMPANY_TEAM_LIST.getByName(COMPANIES.A).clear();
        const listed = await (
          await w.respond(session, "GET /api/teams")
        ).json();
        const opened = [];
        for (const name of ["開発", "営業"]) {
          const { status } = await w.respond(
            session,
            `GET /api/teams/{${name}}`,
          );
          opened.push(...(status === 200 ? [name] : []));
        }

        expect(listed.teams.map(({ name }: { name: string }) => name)).toEqual(
          opened,
        );
        shown.push(`${role} [${assigned}] ${opened}`);
      }
    }
    expect(shown).toEqual([
      "OWNER [] 開発,営業",
      "ADMIN [] 開発,営業",
      "MEMBER [] ",
      "OWNER [開発] 開発,営業",
      "ADMIN [開発] 開発,営業",
      "MEMBER [開発] 開発",
      "OWNER [営業] 開発,営業",
      "ADMIN [営業] 開発,営業",
      "MEMBER [営業] 営業",
      "OWNER [開発,営業] 開発,営業",
      "ADMIN [開発,営業] 開発,営業",
      "MEMBER [開発,営業] 開発,営業",
    ]);
  },
);

it(
  "一覧の DO は session の事業所の名前のものだけを呼び、星取表・自分の情報・メンバーの一覧は呼ばない",
  SEED,
  async (w) => {
    const getByName = vi.spyOn(w.env.COMPANY_TEAM_LIST, "getByName");

    for (const path of ["/api/teams/{開発}", "/api/me", "/api/members"]) {
      expect((await w.respond(OWNER, `GET ${path}`)).status).toBe(200);
    }
    expect(getByName).not.toHaveBeenCalled();
    await w.respond(OWNER, "GET /api/teams");

    const names = new Set(getByName.mock.calls.map(([name]) => name));
    expect(names).toEqual(new Set([COMPANIES.A]));
  },
);

it(
  "置いた一覧は DB を読まずに返し、記入の保存では置き直さず、管理者の書き込みの後は transaction を終えてから置き直す",
  SEED,
  async (w) => {
    const list = w.env.COMPANY_TEAM_LIST.getByName(COMPANIES.A);
    const replace = vi.spyOn(list, "replace");
    const listed = () => w.outcomeOf(MEMBER, "GET /api/teams");
    const own = '{"teams":[{"id":"{開発}","name":"開発"}]}';

    expect(await listed()).toBe(`200 (1 文) ${own}`);
    await w.outcomeOf(MEMBER, 'PUT /api/teams/{開発}/my-levels {"levels":[]}');
    expect(await listed()).toBe(`200 (0 文) ${own}`);
    expect(replace).toHaveBeenCalledOnce();

    const transactions: string[] = [];
    replace.mockImplementationOnce(() => {
      const { settledResults } = w.transaction.mock;
      transactions.push(...settledResults.map(({ type }) => type));
    });
    w.transaction.mockClear();
    await w.respond(OWNER, 'POST /api/teams {"name":"新"}');

    expect(transactions).toEqual(["fulfilled"]);
    expect(await listed()).toContain("200 (0 文)");
  },
);

it(
  "deploy で Worker の version が変わると、前の version が置いた一覧を使わず DB から読む",
  SEED,
  async (w) => {
    await w.respond(OWNER, "GET /api/teams");
    await w.runSql("update teams set name = '後の名前'");
    Object.assign(w.env, { CF_VERSION_METADATA: { id: "v2" } });

    expect(await w.outcomeOf(OWNER, "GET /api/teams")).toBe(
      '200 (1 文) {"teams":[{"id":"{開発}","name":"後の名前"}]}',
    );
  },
);

test("契約の endpoint の失敗は SPA が文言を持つ OperationFailure か認証の失敗だけで、どれも 500 でない状態コードを持つ", () => {
  const identifierOf = (schema: Schema.Top) =>
    SchemaAST.resolveIdentifier(schema.ast);
  const declared = [...OperationFailure.members, ...Authenticated.error];
  const used: Schema.Top[] = [];
  HttpApi.reflect(SpaApi, {
    onGroup: () => {},
    onEndpoint: ({ errors }) => used.push(...[...errors.values()].flat()),
  });

  expect(declared.map(identifierOf)).toEqual(
    expect.arrayContaining(used.map(identifierOf)),
  );
  for (const { ast } of declared) {
    expect(ast.annotations?.httpApiStatus).toEqual(expect.any(Number));
    expect(ast.annotations?.httpApiStatus).not.toBe(500);
  }
});

const meaningsIn = (ast: SchemaAST.AST): string[] => {
  const {
    propertySignatures = [],
    elements = [],
    rest = [],
  } = ast as {
    propertySignatures?: readonly { type: SchemaAST.AST }[];
    elements?: readonly SchemaAST.AST[];
    rest?: readonly SchemaAST.AST[];
  };
  const shapes = ["Objects", "Arrays", "String", "Number", "Boolean"];
  const children = propertySignatures.map(({ type }) => type);
  return [
    ...(shapes.includes(ast._tag) ? [] : [ast._tag]),
    ...(ast.encoding === undefined ? [] : ["encoding"]),
    ...(ast.checks ?? [])
      .map((check) => String(check.annotations?.representation?.id))
      .filter((id) => !/\/(isMaxLength|isFinite)$/.test(id)),
    ...[...children, ...elements, ...rest].flatMap(meaningsIn),
  ];
};

test("契約の要求の schema は JSON の形と大きさの上限だけを書く (値の意味は Service が decode して tagged error にする)", () => {
  const meanings: string[] = [];
  HttpApi.reflect(SpaApi, {
    onGroup: () => {},
    onEndpoint: ({ endpoint: { params, payload, path } }) => {
      const bodies = [...payload.values()].flatMap(({ schemas }) => schemas);
      for (const { ast } of [...(params ? [params] : []), ...bodies]) {
        meanings.push(...meaningsIn(ast).map((found) => `${path} ${found}`));
      }
    },
  });

  expect(meanings).toEqual([]);
});

test("releasedFeatures の欄や flag の欠けた、前の版の server の /api/me の応答も decode できる", () => {
  const me = { userId: "u_1", name: "山田", canManage: true };

  for (const old of [me, { ...me, releasedFeatures: {} }]) {
    expect(Schema.decodeSync(Me)(old)).toEqual(old);
  }
});

const wrangler = readWranglerConfig();

test("全ての route と本番以外の入口の path は run_worker_first に当たる (外れると fetch でも Static Assets が index.html を返す、ADR-0006)", () => {
  const patterns = wrangler.assets.run_worker_first.map(
    (pattern) => new RegExp(`^${pattern.replace(/\*$/, ".*")}$`),
  );
  const served = [
    ...paths,
    "/dev-home",
    "/api/testing/feature-flags/pilot_page",
  ];

  expect(
    served.filter((path) => !patterns.some((pattern) => pattern.test(path))),
  ).toEqual([]);
});
