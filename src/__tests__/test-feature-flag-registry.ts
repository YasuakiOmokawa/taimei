import { Record } from "effect";
import { vi } from "vitest";
import type { FlagRegistry } from "../feature-flag-registry";
import { FEATURE_FLAGS_BINDING, type FeatureFlagsEnv } from "../feature-flags";

export const TEST_FLAG_REGISTRY = {
  example: { removedBy: "#764" },
  pilot_page: { removedBy: "#764" },
} as const satisfies FlagRegistry;

export const TEST_FLAGS = Object.keys(TEST_FLAG_REGISTRY);
export const ALL_UNRELEASED = Record.map(TEST_FLAG_REGISTRY, () => false);

export type Evaluate =
  FeatureFlagsEnv[typeof FEATURE_FLAGS_BINDING]["getBooleanDetails"];

export const bindingAnswering = (answer: Evaluate) => {
  const getBooleanDetails = vi.fn(answer);
  return {
    getBooleanDetails,
    env: { [FEATURE_FLAGS_BINDING]: { getBooleanDetails } },
  };
};
