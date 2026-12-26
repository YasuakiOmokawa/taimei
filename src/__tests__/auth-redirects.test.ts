import {
  buildAccountUrl,
  buildAuthErrorUrl,
  buildAuthLoginUrl,
  buildCompanySignupUrl,
  buildMembersUrl,
} from "@taimei-code/auth-client";
import { beforeEach, expect, it, vi } from "vitest";
import { fixtureCompanyId } from "@/src/services/__tests__/db/seed";
import { createApp } from "../app";
import { SessionVerdict } from "../auth";
import { sessionAnswerOf } from "./fake-auth-host";
import { testEnv } from "./test-env";

const ORIGIN = "http://app.example";
const authBaseUrl = "https://auth.example";
const service = "taimei";

const answer = sessionAnswerOf(fixtureCompanyId("redirects"));
const signedIn = SessionVerdict.SignedIn({ answer });
const justSignedUp = SessionVerdict.SignedIn({
  answer: { ...answer, justSignedUp: true },
});
const withoutCompany = SessionVerdict.SignedIn({
  answer: { ...answer, currentCompany: null },
});
const signedOut = SessionVerdict.NotSignedIn();
const unverified = SessionVerdict.Unverified({ cause: new Error("down") });

const get = (path: string, verdict: SessionVerdict, AUTH_URL = authBaseUrl) =>
  createApp(async () => verdict).request(
    `${ORIGIN}${path}`,
    {},
    testEnv({ AUTH_URL }),
  );
const redirectOf = async (path: string, verdict: SessionVerdict) => {
  const response = await get(path, verdict);
  return `${response.status} ${response.headers.get("Location")}`;
};
const to = (location: string) => `302 ${location}`;

const login = (callbackUrl?: string) => {
  const afterSignIn = new URL("/auth/after-signin", ORIGIN);
  if (callbackUrl) {
    afterSignIn.searchParams.set("callbackUrl", callbackUrl);
  }
  return to(
    buildAuthLoginUrl({
      authBaseUrl,
      service,
      returnTo: afterSignIn.toString(),
      signUpUrl: `${ORIGIN}/auth/after-signup`,
    }),
  );
};
const authError = (reason: "signin_failed" | "signup_already_completed") =>
  to(buildAuthErrorUrl({ authBaseUrl, reason }));
const dashboard = to(`${ORIGIN}/dashboard`);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => vi.restoreAllMocks();
});

it("/auth はログインへ移し、同じ origin の callbackUrl だけを、ログインの後の着地に渡す", async () => {
  expect(await redirectOf("/auth", signedOut)).toBe(login());
  expect(await redirectOf("/auth?callbackUrl=/dashboard/teams", signedIn)).toBe(
    login("/dashboard/teams"),
  );
  for (const query of [
    "callbackUrl=https://evil.example/x",
    "callbackUrl=//evil.example/x",
    "callbackUrl=/a&callbackUrl=/b",
  ]) {
    expect(await redirectOf(`/auth?${query}`, signedIn)).toBe(login());
  }
});

it("after-signin は同じ origin の callbackUrl へ移し、それ以外は /dashboard へ移す", async () => {
  const after = (query: string) =>
    redirectOf(`/auth/after-signin${query}`, signedIn);

  expect(await after("?callbackUrl=/dashboard/teams")).toBe(
    to(`${ORIGIN}/dashboard/teams`),
  );
  for (const query of [
    "",
    "?callbackUrl=/a&callbackUrl=/b",
    "?callbackUrl=/.//evil.example/x",
    "?callbackUrl=/a/..//evil.example/x",
  ]) {
    expect(await after(query)).toBe(dashboard);
  }
});

it("事業所の無い after-signin は、着地を戻り先にした事業所の登録へ移す", async () => {
  const path = "/auth/after-signin?callbackUrl=/dashboard/teams";
  const returnTo = `${ORIGIN}/dashboard/teams`;

  expect(await redirectOf(path, withoutCompany)).toBe(
    to(buildCompanySignupUrl({ authBaseUrl, service, returnTo })),
  );
});

it("after-signup は、作ったばかりの user を /dashboard へ、ほかの user を登録済みの画面へ移す", async () => {
  expect(await redirectOf("/auth/after-signup", justSignedUp)).toBe(dashboard);
  expect(await redirectOf("/auth/after-signup", signedIn)).toBe(
    authError("signup_already_completed"),
  );
});

it("着地で session が無いか確かめられなければ失敗の画面へ移し、確かめられない時だけ 1 回報告する", async () => {
  for (const path of ["/auth/after-signin", "/auth/after-signup"]) {
    vi.mocked(console.error).mockClear();

    expect(await redirectOf(path, signedOut)).toBe(authError("signin_failed"));
    expect(console.error).not.toHaveBeenCalled();
    expect(await redirectOf(path, unverified)).toBe(authError("signin_failed"));
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: "taimei-auth で session を確かめられなかった",
      }),
    );
  }
});

it("account とメンバーの画面へは session を見ずに移し、招待を受けた後は /dashboard に戻す", async () => {
  const returnTo = `${ORIGIN}/dashboard`;

  expect(await redirectOf("/auth/account", signedOut)).toBe(
    to(buildAccountUrl({ authBaseUrl })),
  );
  expect(await redirectOf("/auth/account/members", signedOut)).toBe(
    to(buildMembersUrl({ authBaseUrl, service, returnTo })),
  );
});

it("route の中の例外は 500 の Internal Server Error にして 1 回報告する", async () => {
  const response = await get("/auth/account", signedIn, "not a url");

  expect([response.status, await response.text()]).toEqual([
    500,
    "Internal Server Error",
  ]);
  expect(console.error).toHaveBeenCalledOnce();
});
