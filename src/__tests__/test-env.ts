import type { ExecutionContext } from "hono";
import { vi } from "vitest";
import {
  emptyTeamListStore,
  WORKER_VERSION,
} from "@/src/services/__tests__/request";
import type { Env } from "../app";

export const testEnv = (overrides: Partial<Env> = {}): Env => ({
  AUTH: { fetch: vi.fn<typeof fetch>() },
  AUTH_URL: "https://auth.example",
  HYPERDRIVE: { connectionString: "unused" },
  CF_VERSION_METADATA: { id: WORKER_VERSION },
  FLAGS: { getBooleanDetails: vi.fn() },
  COMPANY_TEAM_LIST: { getByName: () => emptyTeamListStore() },
  ...overrides,
});

export const collectingContext = () => {
  const waited: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => waited.push(promise),
    passThroughOnException: () => {},
    props: {},
  } as ExecutionContext;
  return { ctx, waited };
};
