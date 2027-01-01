import { buildAccountUrl } from "@taimei-code/auth-client";
import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Match, Result } from "effect";
import { HttpApi } from "effect/http-api";
import { type Context, Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { reportError } from "@/src/lib/report-error";
import type { RunPointsFor } from "@/src/services";
import {
  CompanyTeamList,
  type TeamListNamespace,
} from "@/src/services/company-team-list";
import {
  SESSION_HEADER,
  SessionChanged,
  SessionUnverified,
  SpaApi,
  Unauthenticated,
} from "@/src/spa-contract";
import { respondSpaApi, type SessionCheck } from "@/src/spa-http-api";
import {
  type AuthEnv,
  afterSignInLocation,
  afterSignUpLocation,
  inviteMembersLocation,
  loginLocation,
  requestSessionOf,
  type SessionVerdict,
  sameOriginCallbackPath,
} from "./auth";
import { AUTH_PATHS } from "./auth-paths";
import type { FeatureFlagsEnv } from "./feature-flags";

export type Env = AuthEnv &
  FeatureFlagsEnv & {
    readonly HYPERDRIVE: { connectionString: string };
    readonly COMPANY_TEAM_LIST: TeamListNamespace;
    readonly CF_VERSION_METADATA: { readonly id: string };
    readonly SENTRY_DSN?: string;
  };
export type RequestEnv = Env & { readonly runPointsFor: RunPointsFor };
type AppEnv = { Bindings: RequestEnv };

export const teamListsOf = (env: Env) => (companyId: CompanyId) =>
  CompanyTeamList.from(
    env.COMPANY_TEAM_LIST,
    companyId,
    env.CF_VERSION_METADATA.id,
  );

type SessionOf = (
  env: Env,
  cookieHeader: string | undefined,
) => Promise<SessionVerdict>;

const reportingUnverified = (verdict: SessionVerdict) => {
  if (verdict._tag === "Unverified") {
    reportError(
      new Error("taimei-auth で session を確かめられなかった", {
        cause: verdict.cause,
      }),
    );
  }
  return verdict;
};

const rejected = (failure: Unauthenticated | SessionUnverified) => ({
  check: Result.fail(failure),
  mark: undefined,
});

const sessionCheckOf = (
  verdict: SessionVerdict,
  markOfPage: string | undefined,
  versionId: string,
): { readonly check: SessionCheck; readonly mark: string | undefined } =>
  Match.valueTags(verdict, {
    Unverified: () => rejected(new SessionUnverified()),
    NotSignedIn: () => rejected(new Unauthenticated()),
    SignedIn: ({ answer }) => {
      const session = requestSessionOf(answer);
      if (!session) {
        return rejected(new Unauthenticated());
      }
      const mark = `${session.companyId} ${session.userId} ${versionId}`;
      return {
        check:
          markOfPage !== undefined && markOfPage !== mark
            ? Result.fail(new SessionChanged())
            : Result.succeed(session),
        mark,
      };
    },
  });

const originOf = (url: string) => new URL(url).origin;

const callbackPathValidator = validator("query", (query, c) => ({
  callbackPath: sameOriginCallbackPath(
    typeof query.callbackUrl === "string" ? query.callbackUrl : undefined,
    originOf(c.req.url),
  ),
}));

export const createApp = (sessionOf: SessionOf) => {
  const sessionOfRequest = async (c: Context<AppEnv>) =>
    reportingUnverified(await sessionOf(c.env, c.req.header("Cookie")));
  const app = new Hono<AppEnv>()
    .onError((error, c) => {
      if (error instanceof HTTPException) {
        return error.getResponse();
      }
      reportError(error);
      return c.text("Internal Server Error", 500);
    })
    .use(csrf())
    .get(AUTH_PATHS.signIn, callbackPathValidator, (c) =>
      c.redirect(
        loginLocation(
          c.env.AUTH_URL,
          originOf(c.req.url),
          c.req.valid("query").callbackPath,
        ),
      ),
    )
    .get(AUTH_PATHS.afterSignIn, callbackPathValidator, async (c) =>
      c.redirect(
        afterSignInLocation(
          await sessionOfRequest(c),
          c.env.AUTH_URL,
          originOf(c.req.url),
          c.req.valid("query").callbackPath,
        ),
      ),
    )
    .get(AUTH_PATHS.afterSignUp, async (c) =>
      c.redirect(
        afterSignUpLocation(
          await sessionOfRequest(c),
          c.env.AUTH_URL,
          originOf(c.req.url),
        ),
      ),
    )
    .get(AUTH_PATHS.account, (c) =>
      c.redirect(buildAccountUrl({ authBaseUrl: c.env.AUTH_URL })),
    )
    .get(AUTH_PATHS.members, (c) =>
      c.redirect(inviteMembersLocation(c.env.AUTH_URL, originOf(c.req.url))),
    );

  HttpApi.reflect(SpaApi, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => {
      app.on(endpoint.method, endpoint.path, async (c) => {
        const { check, mark } = sessionCheckOf(
          await sessionOfRequest(c),
          c.req.header(SESSION_HEADER),
          c.env.CF_VERSION_METADATA.id,
        );
        const response = await respondSpaApi(c.req.raw, check, c.env);
        if (mark !== undefined) {
          response.headers.set(SESSION_HEADER, mark);
        }
        return response;
      });
    },
  });
  return app;
};
