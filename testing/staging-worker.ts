import type { ExecutionContext } from "hono";
// biome-ignore lint/style/noRestrictedImports: staging の Worker の入口は、印の確認を要求ごとの Pool の中で流す
import { runWithRequestPool } from "@/db/drizzle/pool";
import type { Env } from "@/src/app";
import { requireMarkedDatabase } from "./non-production-database";
import nonProduction from "./worker";

export { CompanyTeamListDurableObject } from "@/src/worker";

const VERSION_HEADER = "Taimei-Staging-Version";

let markedDatabase: Promise<void> | undefined;

const requireMarkedDatabaseOnce = (env: Env, ctx: ExecutionContext) => {
  markedDatabase ??= runWithRequestPool(
    env.HYPERDRIVE.connectionString,
    (promise) => ctx.waitUntil(promise),
    requireMarkedDatabase,
  ).catch((error: unknown) => {
    markedDatabase = undefined;
    throw error;
  });
  ctx.waitUntil(markedDatabase);
  return markedDatabase;
};

export default {
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => {
    await requireMarkedDatabaseOnce(env, ctx);
    const response = await nonProduction.fetch(request, env, ctx);
    const versioned = new Response(response.body, response);
    versioned.headers.set(VERSION_HEADER, env.CF_VERSION_METADATA.id);
    return versioned;
  },
  scheduled: async (controller: unknown, env: Env, ctx: ExecutionContext) => {
    await requireMarkedDatabaseOnce(env, ctx);
    return nonProduction.scheduled(controller, env, ctx);
  },
};
