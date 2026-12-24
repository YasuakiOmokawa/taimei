import { vi } from "vitest";
import { emptyTeamListStore } from "@/src/services/__tests__/request";
import type { Env } from "../app";

export const testEnv = (overrides: Partial<Env> = {}): Env => ({
  AUTH: { fetch: vi.fn<typeof fetch>() },
  AUTH_URL: "https://auth.example",
  HYPERDRIVE: { connectionString: "unused" },
  CF_VERSION_METADATA: { id: "v1" },
  FLAGS: { getBooleanDetails: vi.fn() },
  COMPANY_TEAM_LIST: { getByName: () => emptyTeamListStore() },
  ...overrides,
});
