import type { ExecutionContext } from "hono";
import type { Env } from "@/src/app";
import nonProduction from "./worker";

export { CompanyTeamListDurableObject } from "@/src/worker";

type LocalEnv = Env & { readonly AUTH_SERVICE_URL?: string };

const fetchToOrigin =
  (origin: string): typeof fetch =>
  (input, init) => {
    const request = new Request(input, init);
    const { pathname, search } = new URL(request.url);
    return fetch(new Request(`${origin}${pathname}${search}`, request));
  };

const envReachingAuthHostOf = (env: LocalEnv): Env =>
  env.AUTH_SERVICE_URL
    ? {
        ...env,
        AUTH: { fetch: fetchToOrigin(new URL(env.AUTH_SERVICE_URL).origin) },
      }
    : env;

export default {
  fetch: (request: Request, env: LocalEnv, ctx: ExecutionContext) =>
    nonProduction.fetch(request, envReachingAuthHostOf(env), ctx),
  scheduled: (controller: unknown, env: LocalEnv, ctx: ExecutionContext) =>
    nonProduction.scheduled(controller, envReachingAuthHostOf(env), ctx),
};
