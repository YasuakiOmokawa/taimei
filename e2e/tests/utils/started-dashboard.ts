import { expect, type Page } from "@playwright/test";

export const expectStartedDashboard = async (
  page: Page,
  { effect_ui_dashboard }: { readonly effect_ui_dashboard: boolean },
) => {
  const root = page.locator("#root");
  await (effect_ui_dashboard
    ? expect(root, "effect/ui の dashboard は #root の中に描く").not.toBeEmpty()
    : expect(root, "Foldkit の dashboard は #root を置き換える").toHaveCount(
        0,
      ));
  await expect(page.getByText("画面を表示できませんでした")).toHaveCount(0);
};
