import { expect, test } from "./utils/fixtures";
import { createUser } from "./utils/testing-auth";

test("flag effect_ui_dashboard を on にした要求には新しい dashboard を、付けない要求には今の dashboard を出す", async ({
  signIn,
}) => {
  const context = await signIn(await createUser());
  const page = await context.newPage();

  await page.goto("/dashboard/teams");
  await expect(
    page.getByRole("heading", { name: "チーム", exact: true }),
  ).toBeVisible();

  await page.setExtraHTTPHeaders({
    "x-taimei-testing-released": "effect_ui_dashboard",
  });
  await page.reload();
  await expect(page.getByText("移行中", { exact: true })).toBeVisible();
});
