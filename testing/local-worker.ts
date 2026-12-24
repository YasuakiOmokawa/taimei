import type { ExecutionContext } from "hono";
import type { Env } from "@/src/app";
import { FEATURE_FLAGS_BINDING } from "@/src/feature-flags";
import nonProduction from "./worker";

export { CompanyTeamListDurableObject } from "@/src/worker";

type LocalEnv = Env & { readonly AUTH_SERVICE_URL?: string };

const RELEASED_FLAGS_HEADER = "x-taimei-testing-released";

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

const envReleasingListedFlagsOf = (request: Request, env: Env): Env => {
  const listed = request.headers.get(RELEASED_FLAGS_HEADER);
  if (listed === null) {
    return env;
  }
  const released = new Set(listed.split(",").map((flag) => flag.trim()));
  return {
    ...env,
    [FEATURE_FLAGS_BINDING]: {
      getBooleanDetails: async (flag) => ({ value: released.has(flag) }),
    },
  };
};

export default {
  fetch: (request: Request, env: LocalEnv, ctx: ExecutionContext) =>
    nonProduction.fetch(
      request,
      envReleasingListedFlagsOf(request, envReachingAuthHostOf(env)),
      ctx,
    ),
  scheduled: (controller: unknown, env: LocalEnv, ctx: ExecutionContext) =>
    nonProduction.scheduled(controller, envReachingAuthHostOf(env), ctx),
};
