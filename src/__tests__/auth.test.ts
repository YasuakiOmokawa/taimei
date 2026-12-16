import {
  CONSUMER_API_PATH,
  MAX_CHECKED_USER_IDS,
  type MembershipAnswer,
  NotSignedIn,
  type SessionAnswer,
} from "@taimei-code/auth-client/consumer-api";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { type AuthEnv, checkMembershipsOf, sessionOf } from "../auth";
import {
  failingWith,
  fakeAuthHost,
  outsideContract,
  respondingWith,
  unreachable,
} from "./fake-auth-host";

const COMPANY = fixtureCompanyId("auth");
const SESSION_URL = `https://taimei-auth${CONSUMER_API_PATH}/session`;
const CHECK_MEMBERSHIPS_PATH = `${CONSUMER_API_PATH}/check-memberships`;

const answer: SessionAnswer = {
  user: { id: "u_1", name: "山田 花子" },
  currentCompany: { companyId: COMPANY, role: "ADMIN" },
  members: [
    { userId: "u_1", name: "山田 花子", email: "h@example.com", role: "ADMIN" },
  ],
  justSignedUp: false,
};

type FakeFetch = ReturnType<typeof fakeAuthHost>;

const signedInHost = () =>
  fakeAuthHost({ session: () => answer, checkMemberships: unreachable });

const bindingEnv = (
  binding: FakeFetch = signedInHost(),
  env: Partial<AuthEnv> = {},
) => ({
  binding,
  env: { AUTH: { fetch: binding }, AUTH_URL: "https://auth.example", ...env },
});

const sentUrl = (fetch: FakeFetch, call = 0) =>
  String(fetch.mock.calls[call]?.[0]);

const sentInit = (fetch: FakeFetch, call = 0) => fetch.mock.calls[call]?.[1];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sessionOf の送り先", () => {
  it("AUTH_SERVICE_URL が無ければ、binding の fetch へ、binding が使わない origin の契約の session の path で送り、global の fetch を呼ばない", async () => {
    const globalFetch = signedInHost();
    vi.stubGlobal("fetch", globalFetch);
    const { binding, env } = bindingEnv();

    await sessionOf(env, "c=1");

    expect(sentUrl(binding)).toBe(SESSION_URL);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("AUTH_SERVICE_URL があれば (手元と e2e の Bun の taimei-auth には binding が届かない)、global の fetch へその URL の契約の session の path で送り、binding を呼ばない", async () => {
    const globalFetch = signedInHost();
    vi.stubGlobal("fetch", globalFetch);
    const { binding, env } = bindingEnv(undefined, {
      AUTH_SERVICE_URL: "http://auth.local:3100",
    });

    await sessionOf(env, "c=1");

    expect(sentUrl(globalFetch)).toBe(
      `http://auth.local:3100${CONSUMER_API_PATH}/session`,
    );
    expect(binding).not.toHaveBeenCalled();
  });

  it("redirect: manual で送る (follow だと auth ホストの 302 を辿った先の応答を契約の応答として読む)", async () => {
    const { binding, env } = bindingEnv();

    await sessionOf(env, "c=1");

    expect(sentInit(binding)?.redirect).toBe("manual");
  });

  it("要求の Cookie header を、名前も形も見ずにそのまま渡す", async () => {
    const { binding, env } = bindingEnv();

    await sessionOf(env, "a=1; taimei_session=opaque");

    expect(new Headers(sentInit(binding)?.headers).get("cookie")).toBe(
      "a=1; taimei_session=opaque",
    );
  });

  it("Cookie header の無い要求は、auth ホストに問い合わせずに NotSignedIn (移行の前と同じく、匿名の要求で auth ホストを呼ばない)", async () => {
    const { binding, env } = bindingEnv();

    expect(await sessionOf(env, undefined)).toEqual({ _tag: "NotSignedIn" });
    expect(binding).not.toHaveBeenCalled();
  });
});

describe("sessionOf の答え", () => {
  it("契約の成功の応答は、その値を持つ SignedIn", async () => {
    const { env } = bindingEnv();

    expect(await sessionOf(env, "c=1")).toEqual({ _tag: "SignedIn", answer });
  });

  it("NotSignedIn の失敗は NotSignedIn (ログインしていない)", async () => {
    const { env } = bindingEnv(
      fakeAuthHost({
        session: () => Effect.fail(new NotSignedIn()),
        checkMemberships: unreachable,
      }),
    );

    expect(await sessionOf(env, "c=1")).toEqual({ _tag: "NotSignedIn" });
  });

  it.each([
    ["body の無い 401", () => new Response(null, { status: 401 })],
    ["auth ホストの 500", () => new Response(null, { status: 500 })],
    [
      "auth ホストの 302",
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://auth.example/auth/" },
        }),
    ],
    [
      "契約の知らない role",
      () =>
        outsideContract({
          ...answer,
          currentCompany: { companyId: COMPANY, role: "GUEST" },
        }),
    ],
    [
      "形の合わない事業所 id",
      () =>
        outsideContract({
          ...answer,
          currentCompany: { companyId: "not-a-company", role: "ADMIN" },
        }),
    ],
  ])(
    "%s は、原因を持つ Unverified (確かめられなかった) で、reject しない",
    async (_, respond) => {
      const { env } = bindingEnv(respondingWith(respond));

      expect(await sessionOf(env, "c=1")).toMatchObject({
        _tag: "Unverified",
        cause: expect.anything(),
      });
    },
  );

  it("auth ホストが 10 秒応答しなければ、要求を abort して Unverified", async () => {
    vi.useFakeTimers();
    const hanging = fakeAuthHost({
      session: () => Effect.never,
      checkMemberships: unreachable,
    });
    const { env } = bindingEnv(hanging);

    const verdict = sessionOf(env, "c=1");
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sentInit(hanging)?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await verdict).toMatchObject({ _tag: "Unverified" });
    expect(sentInit(hanging)?.signal?.aborted).toBe(true);
  });
  it("auth ホストが応答の header の後で body を 10 秒止めても、諦めて Unverified", async () => {
    vi.useFakeTimers();
    const stalledBody = respondingWith(
      () =>
        new Response(new ReadableStream({ start: () => {} }), {
          headers: { "content-type": "application/json" },
        }),
    );
    const { env } = bindingEnv(stalledBody);

    const verdict = sessionOf(env, "c=1");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await verdict).toMatchObject({ _tag: "Unverified" });
  });
});

const membershipAnswering = (
  respond: (userIds: readonly string[]) => MembershipAnswer,
) => {
  const sent: (readonly string[])[] = [];
  const fetch = fakeAuthHost({
    session: unreachable,
    checkMemberships: ({ payload: { userIds } }) => {
      sent.push(userIds);
      return respond(userIds);
    },
  });
  return { fetch, sent };
};

describe("checkMembershipsOf", () => {
  it.each<[MembershipAnswer]>([
    [{ _tag: "Active", memberUserIds: ["u_1"] }],
    [{ _tag: "Deleted" }],
    [{ _tag: "NotFound" }],
  ])("契約の答え %o を、そのまま返す", async (contractAnswer) => {
    const { fetch: binding } = membershipAnswering(() => contractAnswer);
    const { env } = bindingEnv(binding);

    const check = await checkMembershipsOf(env)({
      companyId: COMPANY,
      userIds: ["u_1"],
    });

    expect(check).toEqual(contractAnswer);
    expect(sentUrl(binding)).toBe(
      `https://taimei-auth${CHECK_MEMBERSHIPS_PATH}`,
    );
    expect(sentInit(binding)?.method).toBe("POST");
  });

  it("auth ホストの失敗は reject せず、原因を持つ Unknown", async () => {
    const { env } = bindingEnv(failingWith(503));

    const check = await checkMembershipsOf(env)({
      companyId: COMPANY,
      userIds: ["u_1"],
    });

    expect(check).toMatchObject({ _tag: "Unknown", cause: expect.anything() });
  });

  it("分けて送る途中で auth ホストが失敗すると、残りを送らずに Unknown (後ろの事業所の問い合わせの枠を使い切らない)", async () => {
    const binding = failingWith(503);
    const { env } = bindingEnv(binding);

    const check = await checkMembershipsOf(env)({
      companyId: COMPANY,
      userIds: Array.from(
        { length: MAX_CHECKED_USER_IDS * 2 + 1 },
        (_, i) => `u_${i}`,
      ),
    });

    expect(check).toMatchObject({ _tag: "Unknown" });
    expect(binding).toHaveBeenCalledOnce();
  });

  it("userIds が空でも 1 回問い合わせる (事業所が削除済みかを知るため)", async () => {
    const { fetch: binding, sent } = membershipAnswering(() => ({
      _tag: "Deleted",
    }));
    const { env } = bindingEnv(binding);

    const check = await checkMembershipsOf(env)({
      companyId: COMPANY,
      userIds: [],
    });

    expect(check).toEqual({ _tag: "Deleted" });
    expect(sent).toEqual([[]]);
  });

  it("契約の上限を超える userIds は上限ずつに分けて送り、Active の所属する人を合わせる", async () => {
    const userIds = Array.from(
      { length: MAX_CHECKED_USER_IDS + 1 },
      (_, i) => `u_${i}`,
    );
    const { fetch: binding, sent } = membershipAnswering((chunk) => ({
      _tag: "Active",
      memberUserIds: chunk.slice(0, 1),
    }));
    const { env } = bindingEnv(binding);

    const check = await checkMembershipsOf(env)({
      companyId: COMPANY,
      userIds,
    });

    expect(sent.map((chunk) => chunk.length)).toEqual([
      MAX_CHECKED_USER_IDS,
      1,
    ]);
    expect(check).toEqual({
      _tag: "Active",
      memberUserIds: ["u_0", `u_${MAX_CHECKED_USER_IDS}`],
    });
  });
});
