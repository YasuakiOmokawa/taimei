import type { Member } from "@taimei-code/auth-client/consumer-api";
import {
  Context,
  Effect,
  ErrorReporter,
  Layer,
  Logger,
  Match,
  Result,
} from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import {
  HttpApiBuilder,
  type HttpApiEndpoint,
  HttpApiError,
  type HttpApiGroup,
} from "effect/http-api";
import { FEATURE_FLAG_REGISTRY } from "@/src/feature-flag-registry";
import { type FeatureFlagsEnv, releasedFeatures } from "@/src/feature-flags";
import { reportError } from "@/src/lib/report-error";
import {
  runTeamManagement,
  runTeamReads,
  runTeamService,
} from "@/src/services";
import { type DbFailure, isDbFailure } from "@/src/services/failures";
import { isManager, type RequestSession } from "@/src/services/request-session";
import type { TeamManagement } from "@/src/services/team-management";
import type { TeamReads } from "@/src/services/team-reads";
import type { TeamService } from "@/src/services/team-service";
import {
  Authenticated,
  CurrentSession,
  ManagerOnly,
  type Me,
  NotManager,
  type SessionChanged,
  type SessionUnverified,
  SpaApi,
  Unauthenticated,
} from "@/src/spa-contract";

type SessionFailure = Unauthenticated | SessionChanged | SessionUnverified;

export type SessionCheck = Result.Result<RequestSession, SessionFailure>;

type SignedInRequest = {
  readonly session: RequestSession;
  readonly env: FeatureFlagsEnv;
};

const PerRequestSessionCheck = Context.Reference<
  Result.Result<SignedInRequest, SessionFailure>
>("taimei/SessionCheck", {
  defaultValue: () => Result.fail(new Unauthenticated()),
});

const AuthenticatedLive = Layer.succeed(Authenticated, (httpEffect) =>
  Effect.gen(function* () {
    const { session } = yield* Effect.fromResult(yield* PerRequestSessionCheck);
    return yield* Effect.provideService(httpEffect, CurrentSession, session);
  }),
);

const ManagerOnlyLive = Layer.succeed(ManagerOnly, (httpEffect) =>
  Effect.gen(function* () {
    const session = yield* CurrentSession;
    if (!isManager(session.role)) {
      return yield* new NotManager();
    }
    return yield* httpEffect;
  }),
);

type DecodedInput<Endpoint> = Omit<
  HttpApiEndpoint.Request<Endpoint>,
  "request" | "endpoint" | "group"
>;

export type DecodedHandlers = {
  readonly [Group in keyof typeof SpaApi.groups]: {
    readonly [Endpoint in HttpApiGroup.Endpoints<
      (typeof SpaApi.groups)[Group]
    > as HttpApiEndpoint.Identifier<Endpoint>]: (
      input: DecodedInput<Endpoint>,
    ) => Effect.Effect<
      HttpApiEndpoint.Success<Endpoint>["Type"],
      | HttpApiEndpoint.Error<Endpoint>["Type"]
      | HttpApiEndpoint.MiddlewareError<Endpoint>,
      CurrentSession
    >;
  };
};

const signedInRequest = CurrentSession.use(() => PerRequestSessionCheck).pipe(
  Effect.flatMap(Effect.fromResult),
  Effect.orDie,
);

const forSession = <A, E>(
  run: (session: RequestSession) => Effect.Effect<A, E | DbFailure>,
) =>
  signedInRequest.pipe(
    Effect.flatMap(({ session }) => run(session)),
    Effect.catchIf(isDbFailure, ({ cause }) => Effect.die(cause)),
  );

const reading = <A, E>(use: (reads: TeamReads) => Effect.Effect<A, E>) =>
  forSession((session) => runTeamReads(session, use));

const recording = <A, E>(use: (teams: TeamService) => Effect.Effect<A, E>) =>
  forSession((session) => runTeamService(session, use));

const managing = <A, E>(use: (teams: TeamManagement) => Effect.Effect<A, E>) =>
  forSession((session) => runTeamManagement(session, use));

const companyMembersAs = <A>(shown: (member: Member) => A) =>
  Effect.map(signedInRequest, ({ session }) =>
    session.companyMembers.map(shown),
  );

const memberName = ({ name, email }: Member) => name.trim() || email;

const isResponseEncodeFailure = (error: unknown) =>
  HttpApiError.HttpApiSchemaError.is(error) && !ErrorReporter.isIgnored(error);

const unexpectedFailureReporter: ErrorReporter.ErrorReporter = {
  [ErrorReporter.TypeId]: ErrorReporter.TypeId,
  report: ({ cause }) => {
    for (const reason of cause.reasons) {
      Match.valueTags(reason, {
        Die: ({ defect }) => reportError(defect),
        Fail: ({ error }) => {
          if (isResponseEncodeFailure(error)) {
            reportError(error);
          }
        },
        Interrupt: () => {},
      });
    }
  },
};

const handlers: DecodedHandlers = {
  me: {
    get: () =>
      Effect.gen(function* () {
        const { session, env } = yield* signedInRequest;
        return {
          userId: session.userId,
          name: session.userName,
          canManage: isManager(session.role),
          releasedFeatures: yield* releasedFeatures(
            FEATURE_FLAG_REGISTRY,
            env,
            session.companyId,
          ),
        } satisfies Required<Me>;
      }),
  },
  teams: {
    list: () => Effect.all({ teams: reading((reads) => reads.listTeams) }),
    get: ({ params: { teamId } }) =>
      Effect.all({
        team: reading((reads) => reads.getTeam(teamId)),
        members: companyMembersAs((member) => ({
          userId: member.userId,
          name: memberName(member),
        })),
      }),
  },
  myLevels: {
    saveMyLevels: ({ params: { teamId }, payload: { levels } }) =>
      recording((teams) => teams.saveMyLevels(teamId, levels)).pipe(
        Effect.as({}),
      ),
  },
  teamManagement: {
    create: ({ payload: { name } }) =>
      managing((teams) => teams.createTeam(name)),
    rename: ({ params: { teamId }, payload: { name } }) =>
      managing((teams) => teams.renameTeam(teamId, name)).pipe(Effect.as({})),
    delete: ({ params: { teamId } }) =>
      managing((teams) => teams.deleteTeam(teamId)).pipe(Effect.as({})),
    addSkill: ({ params: { teamId }, payload: { name } }) =>
      managing((teams) => teams.addSkill(teamId, name)).pipe(Effect.as({})),
    removeSkill: ({ params: { skillId } }) =>
      managing((teams) => teams.removeSkill(skillId)).pipe(Effect.as({})),
    assign: ({ params: { teamId, userId } }) =>
      managing((teams) => teams.assign(teamId, userId)).pipe(Effect.as({})),
    unassign: ({ params: { teamId, userId } }) =>
      managing((teams) => teams.unassign(teamId, userId)).pipe(Effect.as({})),
  },
  members: {
    list: () =>
      Effect.all({
        members: companyMembersAs((member) => ({
          name: memberName(member),
          email: member.email,
          role: member.role,
        })),
      }),
  },
};

const SpaApiLive = HttpApiBuilder.layer(SpaApi).pipe(
  Layer.provide([
    HttpApiBuilder.group(SpaApi, "me", (h) => h.handleAll(handlers.me)),
    HttpApiBuilder.group(SpaApi, "teams", (h) => h.handleAll(handlers.teams)),
    HttpApiBuilder.group(SpaApi, "myLevels", (h) =>
      h.handleAll(handlers.myLevels),
    ),
    HttpApiBuilder.group(SpaApi, "teamManagement", (h) =>
      h.handleAll(handlers.teamManagement),
    ),
    HttpApiBuilder.group(SpaApi, "members", (h) =>
      h.handleAll(handlers.members),
    ),
  ]),
  Layer.provide([AuthenticatedLive, ManagerOnlyLive]),
  Layer.provide(ErrorReporter.layer([unexpectedFailureReporter])),
  Layer.provide(Logger.layer([Logger.withLeveledConsole(Logger.formatJson)])),
  Layer.provide(HttpServer.layerServices),
);

const buildWebHandler = () =>
  HttpRouter.toWebHandler(SpaApiLive, { disableLogger: true }).handler;

let builtOnFirstRequest: ReturnType<typeof buildWebHandler> | undefined;

export const respondSpaApi = (
  request: Request,
  check: SessionCheck,
  env: FeatureFlagsEnv,
) => {
  builtOnFirstRequest ??= buildWebHandler();
  const signedIn = Result.map(check, (session) => ({ session, env }));
  return builtOnFirstRequest(
    request,
    Context.make(PerRequestSessionCheck, signedIn),
  );
};
