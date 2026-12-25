import type { FeatureFlag } from "../../../src/feature-flag-registry";
import { isReleased } from "../shared/released-features";

export type Start = () => Promise<unknown>;

export type FlaggedStart = {
  readonly flag: FeatureFlag;
  readonly preloadShared: Start;
  readonly released: Start;
  readonly unreleased: Start;
};

export const startFlagged = async ({
  flag,
  preloadShared,
  released,
  unreleased,
}: FlaggedStart) => {
  preloadShared().catch(() => {});
  return (await isReleased(flag)) ? released() : unreleased();
};
