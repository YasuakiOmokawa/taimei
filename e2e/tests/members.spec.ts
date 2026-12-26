import { expect, test } from "./utils/fixtures";
import { createUser } from "./utils/testing-auth";

test("自社のメンバーが出て、別の事業所の人は画面にも API にも出ない", async ({
  signIn,
}) => {
  const otherCompany = await createUser();
  const me = await createUser({ name: "E2E Test User" });
  const context = await signIn(me);
  const page = await context.newPage();

  await page.goto("/dashboard/members");

  const ownRow = page.getByRole("row").filter({ hasText: me.email });
  await expect(ownRow).toContainText("E2E Test User");
  await expect(ownRow).toContainText("オーナー");
  await expect(page.getByText(otherCompany.email)).toHaveCount(0);
  const body = await (await context.request.get("/api/members")).text();
  expect(body).toContain(me.email);
  expect(body).not.toContain(otherCompany.email);
});
