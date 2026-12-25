import type { FeatureFlag } from "../../../src/feature-flag-registry";
import type { Me } from "../../../src/spa-contract";
import { earlyFetchOf } from "./early-fetch";

export const isReleased = async (flag: FeatureFlag) => {
  try {
    const response = await earlyFetchOf("/api/me");
    const me: Pick<Me, "releasedFeatures"> | null = await response
      .clone()
      .json();
    return me?.releasedFeatures?.[flag] === true;
  } catch {
    return false;
  }
};
