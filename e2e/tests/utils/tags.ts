import type { FeatureFlag } from "../../../src/feature-flag-registry";

type DashboardTag =
  | "@dashboard-release"
  | "@dashboard-frame"
  | "@teams"
  | "@team"
  | "@team-management"
  | "@members";

export type Tag = "@public" | DashboardTag;

export const UNMIGRATED_TAGS: readonly DashboardTag[] = [
  "@dashboard-frame",
  "@teams",
  "@team",
  "@team-management",
  "@members",
];

const RELEASED_FLAGS_HEADER = "x-taimei-testing-released";

const EFFECT_UI_DASHBOARD = "effect_ui_dashboard" satisfies FeatureFlag;

export const RELEASING_EFFECT_UI_DASHBOARD = {
  [RELEASED_FLAGS_HEADER]: EFFECT_UI_DASHBOARD,
};

export const releasedFeaturesOf = (
  headers: Readonly<Record<string, string>> | undefined,
) => ({
  [EFFECT_UI_DASHBOARD]:
    headers?.[RELEASED_FLAGS_HEADER] === EFFECT_UI_DASHBOARD,
});
