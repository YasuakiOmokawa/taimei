import { expect, type Page, test } from "@playwright/test";
import {
  AFTER_SIGN_IN_URL,
  AUTH_BASE_URL,
  createUser,
  signIn,
} from "./utils/testing-auth";

const isAuthHost = (url: URL) => url.origin === new URL(AUTH_BASE_URL).origin;

const requestToAuth = (page: Page) =>
  page
    .waitForRequest((request) => isAuthHost(new URL(request.url())))
    .then((request) => new URL(request.url()));

const afterSignInUrlOf = (signInUrl: URL) => {
  const afterSignInUrl = [...signInUrl.searchParams.values()].find((value) =>
    value.startsWith(AFTER_SIGN_IN_URL),
  );
  if (!afterSignInUrl)
    throw new Error(`taimei に戻る先の無いログインの URL: ${signInUrl}`);
  return new URL(afterSignInUrl);
};

test("e2e のブラウザは taimei-auth の host に届かない (taimei の試験が taimei-auth の画面に依存しないため)", async ({
  page,
}) => {
  await expect(page.goto(AUTH_BASE_URL)).rejects.toThrow();
});

test("未ログインで /dashboard を開くと、dashboard に戻る taimei-auth のログインへ送る", async ({
  page,
}) => {
  const [signInUrl] = await Promise.all([
    requestToAuth(page),
    page.goto("/dashboard"),
  ]);

  expect(afterSignInUrlOf(signInUrl).searchParams.get("callbackUrl")).toMatch(
    /^\/dashboard/,
  );
});

test("ランディングページのログインは、taimei に戻る taimei-auth のログインへ送る", async ({
  page,
}) => {
  await page.goto("/");

  const [signInUrl] = await Promise.all([
    requestToAuth(page),
    page.getByRole("link", { name: "ログイン", exact: true }).first().click(),
  ]);

  expect(() => afterSignInUrlOf(signInUrl)).not.toThrow();
});

test("事業所の無い利用者が /dashboard を開くと、チーム一覧に戻る taimei-auth の事業所登録へ送られる", async ({
  browser,
}) => {
  const context = await signIn(browser, await createUser({ companies: [] }));
  const page = await context.newPage();
  const [signInUrl] = await Promise.all([
    requestToAuth(page),
    page.goto("/dashboard"),
  ]);
  const afterSignInUrl = afterSignInUrlOf(signInUrl);

  const response = await context.request.get(afterSignInUrl.toString(), {
    maxRedirects: 0,
  });

  expect(response.status()).toBe(302);
  const companySignupUrl = new URL(response.headers().location ?? "");
  expect(isAuthHost(companySignupUrl)).toBe(true);
  expect([...companySignupUrl.searchParams.values()]).toContain(
    new URL("/dashboard/teams", AFTER_SIGN_IN_URL).toString(),
  );

  await context.close();
});
