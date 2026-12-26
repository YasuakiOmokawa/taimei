import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { SESSION_HEADER } from "../../../../src/spa-contract";
import { SpaHttpClient } from "../spa-http-client";

const ME = { userId: "u_1", name: "山田", canManage: false };

const marked = (mark: string | undefined, body: unknown = ME) =>
  Response.json(body, {
    headers: mark === undefined ? {} : { [SESSION_HEADER]: mark },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

const documentAnswering = (...responses: readonly Response[]) => {
  const waiting = [...responses];
  const sent: Request[] = [];
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Request(input, init));
      return waiting.shift() ?? Response.error();
    },
  );
  const run = <A>(
    use: (
      client: SpaHttpClient["Service"],
    ) => Effect.Effect<A, { _tag: string }>,
  ) =>
    SpaHttpClient.use(use).pipe(
      Effect.as("成功"),
      Effect.catch(({ _tag }) => Effect.succeed(_tag)),
    );
  return {
    sent,
    outcomes: (count: number) =>
      Effect.runPromise(
        Effect.all(
          Array.from({ length: count }, () => run((client) => client.me.get())),
        ).pipe(Effect.provide(SpaHttpClient.layer("http://app.example"))),
      ),
    create: () =>
      Effect.runPromise(
        run((client) =>
          client.teamManagement.create({ payload: { name: "開発" } }),
        ).pipe(Effect.provide(SpaHttpClient.layer("http://app.example"))),
      ),
  };
};

const stubEarlyFetches = (response: Response, path = "/api/me") => {
  const early = new Map([[path, Promise.resolve(response)]]);
  vi.stubGlobal("taimeiEarlyFetches", early);
  return early;
};

it("最初に受けた session の印を後の要求に付け、違う印の応答は SessionChanged の失敗にする", async () => {
  const { sent, outcomes } = documentAnswering(
    marked(undefined),
    marked("m1"),
    marked("m1"),
    marked("m2"),
  );

  expect(await outcomes(4)).toEqual(["成功", "成功", "成功", "SessionChanged"]);
  expect(sent.map(({ headers }) => headers.get(SESSION_HEADER))).toEqual([
    null,
    null,
    "m1",
    "m1",
  ]);
});

it("JS の前に始めた取得は、同じ path の GET が 1 回だけ使い、その印も最初の印として覚える", async () => {
  const early = stubEarlyFetches(marked("m1"));
  const { sent, outcomes } = documentAnswering(marked("m2"));

  expect(await outcomes(2)).toEqual(["成功", "SessionChanged"]);
  expect(sent).toHaveLength(1);
  expect(early.size).toBe(0);
});

it("同じ path でも GET でない要求は、JS の前に始めた取得を使わずに残す", async () => {
  const early = stubEarlyFetches(marked("m1", { teams: [] }), "/api/teams");
  const { sent, create } = documentAnswering(marked("m1", { id: "t_1" }));

  expect(await create()).toBe("成功");
  expect(sent).toHaveLength(1);
  expect(early.size).toBe(1);
});

it("client を組み直すと (別の document)、前の印を持ち越さない", async () => {
  const { outcomes } = documentAnswering(marked("m1"), marked("m2"));

  expect([await outcomes(1), await outcomes(1)]).toEqual([["成功"], ["成功"]]);
});

it("要求に、trace を伝える header を付けない", async () => {
  const { sent, outcomes } = documentAnswering(marked("m1"));

  await outcomes(1);

  expect(
    [...(sent[0]?.headers.keys() ?? [])].filter((name) =>
      /trace|b3/.test(name),
    ),
  ).toEqual([]);
});
