import type { ExecutionContext } from "hono";
import { vi } from "vitest";
import { runPointsOn } from "@/src/services";
import { dbInRollback } from "@/src/services/__tests__/db/test-db";
import {
  emptyTeamListStore,
  WORKER_VERSION,
} from "@/src/services/__tests__/request";
import { type Env, type RequestEnv, teamListsOf } from "../app";

export const testEnv = (overrides: Partial<Env> = {}): RequestEnv => {
  const env: Env = {
    AUTH: { fetch: vi.fn<typeof fetch>() },
    AUTH_URL: "https://auth.example",
    HYPERDRIVE: { connectionString: "unused" },
    CF_VERSION_METADATA: { id: WORKER_VERSION },
    FLAGS: { getBooleanDetails: vi.fn() },
    COMPANY_TEAM_LIST: { getByName: () => emptyTeamListStore() },
    ...overrides,
  };
  return Object.assign(env, {
    runPointsFor: runPointsOn(dbInRollback, teamListsOf(env)),
  });
};

export const collectingContext = () => {
  const waited: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => waited.push(promise),
    passThroughOnException: () => {},
    props: {},
  } as ExecutionContext;
  return { ctx, waited };
};
