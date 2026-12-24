import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Match, Result } from "effect";
import { HttpApi } from "effect/http-api";
import { type Context, Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { reportError } from "@/src/lib/report-error";
import { CompanyTeamList } from "@/src/services/company-team-list";
import type { TeamListStub } from "@/src/services/team-list-store";
import {
  SESSION_HEADER,
  SessionChanged,
  SessionUnverified,
  SpaApi,
  Unauthenticated,
} from "@/src/spa-contract";
import { type SessionCheck, spaApiResponder } from "@/src/spa-http-api";
import {
  type AuthEnv,
  accountLocation,
  afterSignInLocation,
  afterSignUpLocation,
  inviteMembersLocation,
  loginLocation,
  requestSessionOf,
  type SessionVerdict,
  sameOriginCallbackPath,
} from "./auth";
import type { FeatureFlagsEnv } from "./feature-flags";

export type Env = AuthEnv &
  FeatureFlagsEnv & {
    readonly HYPERDRIVE: { connectionString: string };
    readonly COMPANY_TEAM_LIST: {
      getByName(name: string): TeamListStub;
    };
    readonly CF_VERSION_METADATA: { readonly id: string };
    readonly SENTRY_DSN?: string;
  };
type AppEnv = { Bindings: Env };

export const companyTeamListOf = (env: Env, companyId: CompanyId) =>
  CompanyTeamList.fromStub(
    () => env.COMPANY_TEAM_LIST.getByName(companyId),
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

export const sessionCheckOf = (
  verdict: SessionVerdict,
  markOfPage: string | undefined,
  versionId: string,
  teamListOf: (companyId: CompanyId) => CompanyTeamList["Service"],
): { readonly check: SessionCheck; readonly mark: string | undefined } =>
  Match.valueTags(verdict, {
    Unverified: () => rejected(new SessionUnverified()),
    NotSignedIn: () => rejected(new Unauthenticated()),
    SignedIn: ({ answer }) => {
      const session = requestSessionOf(answer, teamListOf);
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

const respondSpaApi = spaApiResponder();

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
    .get("/auth", callbackPathValidator, (c) =>
      c.redirect(
        loginLocation(
          c.env.AUTH_URL,
          originOf(c.req.url),
          c.req.valid("query").callbackPath,
        ),
      ),
    )
    .get("/auth/after-signin", callbackPathValidator, async (c) =>
      c.redirect(
        afterSignInLocation(
          await sessionOfRequest(c),
          c.env.AUTH_URL,
          originOf(c.req.url),
          c.req.valid("query").callbackPath,
        ),
      ),
    )
    .get("/auth/after-signup", async (c) =>
      c.redirect(
        afterSignUpLocation(
          await sessionOfRequest(c),
          c.env.AUTH_URL,
          originOf(c.req.url),
        ),
      ),
    )
    .get("/auth/account", (c) => c.redirect(accountLocation(c.env.AUTH_URL)))
    .get("/auth/account/members", (c) =>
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
          (companyId) => companyTeamListOf(c.env, companyId),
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
