import {
  CONSUMER_API_PATH,
  MAX_CHECKED_USER_IDS,
  type MembershipAnswer,
  NotSignedIn,
} from "@taimei-code/auth-client/consumer-api";
import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { checkMembershipsOf, sessionOf } from "../auth";
import {
  failingWith,
  fakeAuthHost,
  membershipAnsweringHost,
  outsideContract,
  respondingWith,
  sessionAnswerOf,
  signedInHost,
} from "./fake-auth-host";

const COMPANY = fixtureCompanyId("auth");
const answer = sessionAnswerOf(COMPANY);
const SIGNED_IN = { _tag: "SignedIn", answer };
const NOT_SIGNED_IN = { _tag: "NotSignedIn" };
const UNVERIFIED = { _tag: "Unverified", cause: expect.anything() };
const BASE = `https://taimei-auth${CONSUMER_API_PATH}`;

type FakeFetch = ReturnType<typeof respondingWith>;

const envWith = (fetch: FakeFetch) => ({
  AUTH: { fetch },
  AUTH_URL: "https://auth.example",
});

const sentBy = (fetch: FakeFetch) =>
  fetch.mock.calls.map(([url, init]) =>
    [
      init?.method,
      String(url),
      `redirect=${init?.redirect}`,
      `cookie=${new Headers(init?.headers).get("cookie")}`,
    ].join(" "),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const answering = (body: object) =>
  respondingWith(() =>
    outsideContract({
      ...answer,
      currentCompany: { ...answer.currentCompany, ...body },
    }),
  );

it.each<[string, () => FakeFetch, object]>([
  ["契約の成功の応答", () => signedInHost(answer), SIGNED_IN],
  [
    "NotSignedIn の失敗",
    () => fakeAuthHost({ session: () => Effect.fail(new NotSignedIn()) }),
    NOT_SIGNED_IN,
  ],
  ["body の無い 401", () => failingWith(401), UNVERIFIED],
  ["500", () => failingWith(500), UNVERIFIED],
  [
    "302",
    () =>
      respondingWith(
        () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://auth.example/auth/" },
          }),
      ),
    UNVERIFIED,
  ],
  ["契約の知らない role", () => answering({ role: "GUEST" }), UNVERIFIED],
  [
    "形の合わない事業所 id",
    () => answering({ companyId: "not-a-company" }),
    UNVERIFIED,
  ],
])(
  "auth ホストが%sを返すと、sessionOf の判定が決まる (cookie はそのまま binding へ、redirect を辿らず、global の fetch は使わない)",
  async (_, host, verdict) => {
    const globalFetch = vi.fn();
    vi.stubGlobal("fetch", globalFetch);
    const fetch = host();

    expect(await sessionOf(envWith(fetch), "a=1; taimei=opaque")).toEqual(
      verdict,
    );
    expect(sentBy(fetch)).toEqual([
      `GET ${BASE}/session redirect=manual cookie=a=1; taimei=opaque`,
    ]);
    expect(globalFetch).not.toHaveBeenCalled();
  },
);

it("Cookie header の無い要求は、auth ホストに問い合わせずに NotSignedIn", async () => {
  const fetch = signedInHost(answer);

  expect(await sessionOf(envWith(fetch), undefined)).toEqual(NOT_SIGNED_IN);
  expect(fetch).not.toHaveBeenCalled();
});

it.each<[string, () => FakeFetch]>([
  ["応答しない", () => fakeAuthHost({ session: () => Effect.never })],
  [
    "応答の header の後で body を止める",
    () =>
      respondingWith(
        () =>
          new Response(new ReadableStream(), {
            headers: { "content-type": "application/json" },
          }),
      ),
  ],
])(
  "auth ホストが%sと、10 秒で要求を abort して Unverified にする",
  async (_, host) => {
    vi.useFakeTimers();
    const fetch = host();
    let settled = false;

    const verdict = sessionOf(envWith(fetch), "c=1").finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toBe(true);
    expect(await verdict).toEqual(UNVERIFIED);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  },
);

const usersNumbering = (count: number) =>
  Array.from({ length: count }, (_, i) => `u_${i}`);

const checking = async (fetch: FakeFetch, userIds: string[]) => {
  const check = await checkMembershipsOf(envWith(fetch))({
    companyId: COMPANY,
    userIds,
  });
  for (const sent of sentBy(fetch)) {
    expect(sent).toBe(
      `POST ${BASE}/check-memberships redirect=manual cookie=null`,
    );
  }
  return check;
};

it.each<[MembershipAnswer]>([
  [{ _tag: "Active", memberUserIds: ["u_1"] }],
  [{ _tag: "Deleted" }],
  [{ _tag: "NotFound" }],
])("checkMembershipsOf は、契約の答え %o をそのまま返す", async (answered) => {
  const { fetch } = membershipAnsweringHost(() => answered);

  expect(await checking(fetch, ["u_1"])).toEqual(answered);
});

it.each([
  [0, [0]],
  [MAX_CHECKED_USER_IDS + 1, [MAX_CHECKED_USER_IDS, 1]],
])(
  "userIds %i 件は、上限ずつに分けて少なくとも 1 回問い合わせ (事業所が削除済みかを知る)、Active の所属する人を合わせる",
  async (count, chunks) => {
    const { fetch, sent } = membershipAnsweringHost((userIds) => ({
      _tag: "Active",
      memberUserIds: userIds.slice(0, 1),
    }));

    const check = await checking(fetch, usersNumbering(count));

    expect(sent.map((userIds) => userIds.length)).toEqual(chunks);
    expect(check).toEqual({
      _tag: "Active",
      memberUserIds: count === 0 ? [] : ["u_0", `u_${MAX_CHECKED_USER_IDS}`],
    });
  },
);

it("auth ホストが失敗すると、reject せずに Unknown にし、残りを送らない (後ろの事業所の問い合わせの枠を使い切らない)", async () => {
  const fetch = failingWith(503);

  const check = await checking(
    fetch,
    usersNumbering(MAX_CHECKED_USER_IDS * 2 + 1),
  );

  expect(check).toMatchObject({ _tag: "Unknown", cause: expect.anything() });
  expect(fetch).toHaveBeenCalledOnce();
});
