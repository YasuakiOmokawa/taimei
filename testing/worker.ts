import { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { buildDevHomeUrl } from "@taimei-code/auth-client-non-production";
import { Effect } from "effect";
import type { ExecutionContext } from "hono";
import type { Env } from "@/src/app";
import { SERVICE_NAME } from "@/src/auth";
import { evaluationDetails } from "@/src/feature-flags";
import production from "@/src/worker";

export { CompanyTeamListDurableObject } from "@/src/worker";

const FEATURE_FLAG_PATH = /^\/api\/testing\/feature-flags\/([\w-]+)$/;

const observedEvaluation = async (
  env: Env,
  flag: string,
  companyId: string | null,
) => {
  if (!companyId) {
    return new Response("query の companyId が無い", { status: 400 });
  }
  const { value, reason, errorCode } = await Effect.runPromise(
    evaluationDetails(
      env,
      flag,
      CompanyId.make(companyId, { disableChecks: true }),
    ),
  );
  return Response.json({ value, reason, errorCode });
};

const nonProductionResponse = (request: Request, env: Env) => {
  if (request.method !== "GET") {
    return undefined;
  }
  const url = new URL(request.url);
  if (url.pathname === "/dev-home") {
    return Response.redirect(
      buildDevHomeUrl({
        authBaseUrl: env.AUTH_URL,
        service: SERVICE_NAME,
        returnTo: `${url.origin}/`,
      }),
    );
  }
  const flag = FEATURE_FLAG_PATH.exec(url.pathname)?.[1];
  return flag === undefined
    ? undefined
    : observedEvaluation(env, flag, url.searchParams.get("companyId"));
};

export default {
  ...production,
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    nonProductionResponse(request, env) ?? production.fetch(request, env, ctx),
};
