import type { Page } from "@playwright/test";
import { expect, type SignIn, test } from "./utils/fixtures";
import { createUser } from "./utils/testing-auth";

const openFrame = async (signIn: SignIn) => {
  const context = await signIn(await createUser());
  const page = await context.newPage();
  await page.goto("/dashboard/no-such-page");
  await expect(page.getByText("Not Found", { exact: true })).toBeVisible();
  return page;
};

const markDocument = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.openedBefore = "";
  });

const isSameDocument = (page: Page) =>
  page.evaluate(() => "openedBefore" in document.documentElement.dataset);

test("footer のプライバシーポリシーは、document を読み直して公開ページへ移る", {
  tag: "@dashboard-frame",
}, async ({ signIn }) => {
  const page = await openFrame(signIn);
  await markDocument(page);

  await page
    .getByRole("link", { name: "プライバシーポリシー", exact: true })
    .click();

  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page).toHaveTitle("プライバシーポリシー");
  expect(await isSameDocument(page)).toBe(false);
});

test("header の設定は、今の画面を残したまま、taimei-auth の設定を新しいタブで開く", {
  tag: "@dashboard-frame",
}, async ({ signIn }) => {
  const page = await openFrame(signIn);
  await markDocument(page);
  const opened = page
    .context()
    .waitForEvent("request", (request) =>
      request.url().endsWith("/auth/account"),
    );

  await page.getByRole("link", { name: "設定", exact: true }).click();

  expect((await opened).isNavigationRequest()).toBe(true);
  await expect(page).toHaveURL(/\/dashboard\/no-such-page$/);
  expect(await isSameDocument(page)).toBe(true);
});

test("header のメンバーは、document を読み直さずに移り、窓を先頭から出す", {
  tag: "@dashboard-frame",
}, async ({ signIn }) => {
  const page = await openFrame(signIn);
  await markDocument(page);
  await page.evaluate(() => {
    document.body.style.minHeight = "300vh";
    window.scrollTo(0, 400);
  });

  await page.getByRole("link", { name: "メンバー", exact: true }).click();

  await expect(page).toHaveURL(/\/dashboard\/members$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await isSameDocument(page)).toBe(true);
});
