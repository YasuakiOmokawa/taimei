import {
  buildAccountUrl,
  buildAuthErrorUrl,
  buildAuthLoginUrl,
  buildCompanySignupUrl,
  buildMembersUrl,
} from "@taimei-code/auth-client";
import {
  type CompanyId,
  ConsumerApi,
  MAX_CHECKED_USER_IDS,
  type SessionAnswer,
} from "@taimei-code/auth-client/consumer-api";
import { Array as Arr, Data, Duration, Effect } from "effect";
// biome-ignore lint/style/noRestrictedImports: auth ホストへの契約の client を作るのは src/auth.ts だけ
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import {
  type CheckMemberships,
  MembershipCheck,
  mergeMembershipChecks,
} from "@/src/lib/membership-answer";
import type { CompanyTeamList } from "@/src/services/company-team-list";
import type { RequestSession } from "@/src/services/request-session";

export type AuthEnv = {
  readonly AUTH: { fetch: typeof fetch };
  readonly AUTH_URL: string;
  readonly AUTH_SERVICE_URL?: string;
  readonly AUTH_SERVICE_KEY?: string;
};

const AUTH_TIMEOUT = Duration.seconds(10);
const SERVICE_BINDING_UNUSED_ORIGIN = "https://taimei-auth";

const fetchToAuthOf = (env: AuthEnv): typeof fetch =>
  env.AUTH_SERVICE_URL
    ? (input, init) => fetch(input, init)
    : (input, init) => env.AUTH.fetch(input, init);

const consumerApiOf = (env: AuthEnv) =>
  Effect.runSync(
    HttpApiClient.make(ConsumerApi, {
      baseUrl: env.AUTH_SERVICE_URL ?? SERVICE_BINDING_UNUSED_ORIGIN,
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, fetchToAuthOf(env)),
      Effect.provideService(FetchHttpClient.RequestInit, {
        redirect: "manual",
      }),
    ),
  ).consumer;

export type SessionVerdict = Data.TaggedEnum<{
  SignedIn: { readonly answer: SessionAnswer };
  NotSignedIn: {};
  Unverified: { readonly cause: unknown };
}>;
export const SessionVerdict = Data.taggedEnum<SessionVerdict>();

export const sessionOf = (
  env: AuthEnv,
  cookieHeader: string | undefined,
): Promise<SessionVerdict> =>
  cookieHeader === undefined
    ? Promise.resolve(SessionVerdict.NotSignedIn())
    : consumerApiOf(env)
        .session({ headers: { cookie: cookieHeader } })
        .pipe(
          Effect.timeout(AUTH_TIMEOUT),
          Effect.map((answer) => SessionVerdict.SignedIn({ answer })),
          Effect.catchTag("NotSignedIn", () =>
            Effect.succeed(SessionVerdict.NotSignedIn()),
          ),
          Effect.catch((cause) =>
            Effect.succeed(SessionVerdict.Unverified({ cause })),
          ),
          Effect.runPromise,
        );

const userIdChunksOf = (
  userIds: readonly string[],
): Arr.NonEmptyReadonlyArray<readonly string[]> =>
  Arr.isReadonlyArrayNonEmpty(userIds)
    ? Arr.chunksOf(userIds, MAX_CHECKED_USER_IDS)
    : [[]];

export const checkMembershipsOf = (env: AuthEnv): CheckMemberships => {
  const consumer = consumerApiOf(env);
  return ({ companyId, userIds }) =>
    Effect.forEach(userIdChunksOf(userIds), (chunk) =>
      consumer
        .checkMemberships({ payload: { companyId, userIds: chunk } })
        .pipe(Effect.timeout(AUTH_TIMEOUT)),
    ).pipe(
      Effect.map((answers) => {
        const checks: readonly MembershipCheck[] = answers;
        return checks.reduce(mergeMembershipChecks);
      }),
      Effect.catch((cause) =>
        Effect.succeed(MembershipCheck.Unknown({ cause })),
      ),
      Effect.runPromise,
    );
};

export const requestSessionOf = (
  { user, currentCompany, members }: SessionAnswer,
  companyTeamListOf: (companyId: CompanyId) => CompanyTeamList["Service"],
): RequestSession | undefined =>
  currentCompany
    ? {
        companyId: currentCompany.companyId,
        userId: user.id,
        userName: user.name,
        role: currentCompany.role,
        companyMembers: members,
        companyTeamListOf,
      }
    : undefined;

const DEFAULT_LANDING_PATH = "/dashboard";

export const SERVICE_NAME = "taimei";

const signInFailedLocation = (authUrl: string) =>
  buildAuthErrorUrl({ authBaseUrl: authUrl, reason: "signin_failed" });

export const sameOriginCallbackPath = (
  callbackUrl: string | undefined,
  origin: string,
) => {
  if (!callbackUrl || !URL.canParse(callbackUrl, origin)) return undefined;
  const url = new URL(callbackUrl, origin);
  const isProtocolRelative = url.pathname.startsWith("//");
  return url.origin === origin && !isProtocolRelative
    ? url.pathname + url.search
    : undefined;
};

export const loginLocation = (
  authUrl: string,
  origin: string,
  callbackPath: string | undefined,
) => {
  const afterSignIn = new URL("/auth/after-signin", origin);
  if (callbackPath) afterSignIn.searchParams.set("callbackUrl", callbackPath);
  return buildAuthLoginUrl({
    authBaseUrl: authUrl,
    service: SERVICE_NAME,
    returnTo: afterSignIn.toString(),
    signUpUrl: new URL("/auth/after-signup", origin).toString(),
  });
};

export const inviteMembersLocation = (authUrl: string, origin: string) =>
  buildMembersUrl({
    authBaseUrl: authUrl,
    service: SERVICE_NAME,
    returnTo: new URL(DEFAULT_LANDING_PATH, origin).toString(),
  });

export const afterSignInLocation = (
  verdict: SessionVerdict,
  authUrl: string,
  origin: string,
  callbackPath = DEFAULT_LANDING_PATH,
) => {
  if (verdict._tag !== "SignedIn") return signInFailedLocation(authUrl);
  const landing = new URL(callbackPath, origin).toString();
  if (!verdict.answer.currentCompany)
    return buildCompanySignupUrl({
      authBaseUrl: authUrl,
      service: SERVICE_NAME,
      returnTo: landing,
    });
  return landing;
};

export const afterSignUpLocation = (
  verdict: SessionVerdict,
  authUrl: string,
  origin: string,
) => {
  if (verdict._tag !== "SignedIn") return signInFailedLocation(authUrl);
  if (!verdict.answer.justSignedUp)
    return buildAuthErrorUrl({
      authBaseUrl: authUrl,
      reason: "signup_already_completed",
    });
  return new URL(DEFAULT_LANDING_PATH, origin).toString();
};

export const accountLocation = (authUrl: string) =>
  buildAccountUrl({ authBaseUrl: authUrl });
