import { expect, test } from "./utils/fixtures";
import { expectStartedDashboard } from "./utils/started-dashboard";
import { releasedFeaturesOf } from "./utils/tags";
import { createUser } from "./utils/testing-auth";

test("project の header どおりに、/api/me が flag を答え、入口が新しい dashboard か今の dashboard を起動する", {
  tag: "@dashboard-release",
}, async ({ signIn, extraHTTPHeaders }) => {
  const releasedFeatures = releasedFeaturesOf(extraHTTPHeaders);
  const context = await signIn(await createUser());
  const page = await context.newPage();
  const answered = page.waitForResponse("**/api/me");

  await page.goto("/dashboard/teams");

  expect(await (await answered).json()).toMatchObject({ releasedFeatures });
  await expectStartedDashboard(page, releasedFeatures);
});
