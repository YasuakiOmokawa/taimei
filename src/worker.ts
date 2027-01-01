import * as Sentry from "@sentry/cloudflare";
import type { ExecutionContext } from "hono";
import { withRequestDb } from "@/db/request-db";
import type { UnscopedDb } from "@/db/scoped";
import { purgeDeparted } from "@/src/lib/purge-departed";
import { sendErrorReportsTo } from "@/src/lib/report-error";
import { runPointsOn } from "@/src/services";
import { createApp, type Env, teamListsOf } from "./app";
import { checkMembershipsOf, sessionOf } from "./auth";

export { CompanyTeamListDurableObject } from "./company-team-list-durable-object";

sendErrorReportsTo(Sentry.captureException);

const app = createApp(sessionOf);

const usingDb = <T>(
  env: Env,
  ctx: ExecutionContext,
  use: (db: UnscopedDb) => Promise<T>,
) =>
  withRequestDb(
    env.HYPERDRIVE.connectionString,
    (promise) => ctx.waitUntil(promise),
    use,
  );

export const handler = {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    usingDb(env, ctx, async (db) =>
      app.fetch(
        request,
        { ...env, runPointsFor: runPointsOn(db, teamListsOf(env)) },
        ctx,
      ),
    ),
  scheduled: async (_controller: unknown, env: Env, ctx: ExecutionContext) => {
    const report = await usingDb(env, ctx, (db) =>
      purgeDeparted({
        db,
        checkMemberships: checkMembershipsOf(env),
        teamListOf: teamListsOf(env),
        startedAt: new Date(),
      }),
    );
    console.info("purge-departed", report);
  },
};

const PARAMS_IN_DRIZZLE_ERROR_MESSAGE = /\nparams: [\s\S]*/;

const withoutQueryParams = (event: Sentry.ErrorEvent) => {
  for (const exception of event.exception?.values ?? []) {
    if (exception.value !== undefined) {
      exception.value = exception.value.replace(
        PARAMS_IN_DRIZZLE_ERROR_MESSAGE,
        "",
      );
    }
  }
  return event;
};

export const sentryOptions = (env: Env): Sentry.CloudflareOptions => ({
  dsn: env.SENTRY_DSN,
  integrations: [
    Sentry.httpServerIntegration({ maxRequestBodySize: "none" }),
    Sentry.consoleIntegration({ levels: [] }),
  ],
  beforeSend: withoutQueryParams,
});

export default Sentry.withSentry(sentryOptions, handler);
