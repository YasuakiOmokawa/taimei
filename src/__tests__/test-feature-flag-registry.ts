import type { FlagRegistry } from "../feature-flag-registry";

export const TEST_FLAG_REGISTRY = {
  example: { removedBy: "#764" },
  pilot_page: { removedBy: "#764" },
} as const satisfies FlagRegistry;
