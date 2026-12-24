import type { Role } from "@taimei-code/auth-client/consumer-api";
import { Context, Record, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
} from "effect/http-api";
import { LEVELS } from "../db/column-values";
import { SkillId, TeamId } from "../db/ids";
import { FEATURE_FLAG_REGISTRY } from "./feature-flag-registry";

export const SESSION_HEADER = "x-taimei-session";

export class Unauthenticated extends Schema.TaggedError<
  Unauthenticated,
  { readonly brand: unique symbol }
>()("Unauthenticated", {}, { httpApiStatus: 401 }) {}

export class SessionChanged extends Schema.TaggedError<
  SessionChanged,
  { readonly brand: unique symbol }
>()("SessionChanged", {}, { httpApiStatus: 409 }) {}

export class SessionUnverified extends Schema.TaggedError<
  SessionUnverified,
  { readonly brand: unique symbol }
>()("SessionUnverified", {}, { httpApiStatus: 503 }) {}

export class NotManager extends Schema.TaggedError<
  NotManager,
  { readonly brand: unique symbol }
>()("NotManager", {}, { httpApiStatus: 403 }) {}

export class TeamNotFound extends Schema.TaggedError<
  TeamNotFound,
  { readonly brand: unique symbol }
>()("TeamNotFound", { teamId: Schema.String }, { httpApiStatus: 404 }) {}

export class SkillNotFound extends Schema.TaggedError<
  SkillNotFound,
  { readonly brand: unique symbol }
>()("SkillNotFound", {}, { httpApiStatus: 404 }) {}

export class NotCompanyMember extends Schema.TaggedError<
  NotCompanyMember,
  { readonly brand: unique symbol }
>()("NotCompanyMember", { userId: Schema.String }, { httpApiStatus: 422 }) {}

export class InvalidName extends Schema.TaggedError<
  InvalidName,
  { readonly brand: unique symbol }
>()("InvalidName", {}, { httpApiStatus: 422 }) {}

export class DuplicateName extends Schema.TaggedError<
  DuplicateName,
  { readonly brand: unique symbol }
>()("DuplicateName", {}, { httpApiStatus: 409 }) {}

export class NotAssigned extends Schema.TaggedError<
  NotAssigned,
  { readonly brand: unique symbol }
>()("NotAssigned", {}, { httpApiStatus: 403 }) {}

export class InvalidLevel extends Schema.TaggedError<
  InvalidLevel,
  { readonly brand: unique symbol }
>()("InvalidLevel", {}, { httpApiStatus: 422 }) {}

export const OperationFailure = Schema.Union([
  NotManager,
  TeamNotFound,
  SkillNotFound,
  NotCompanyMember,
  InvalidName,
  DuplicateName,
  NotAssigned,
  InvalidLevel,
]);
export type OperationFailure = typeof OperationFailure.Type;

export const Level = Schema.Literals(LEVELS);
export type Level = typeof Level.Type;

export const Team = Schema.Struct({ id: TeamId, name: Schema.String });

export const TeamList = Schema.Struct({ teams: Schema.Array(Team) });
export type TeamList = typeof TeamList.Type;

export const SkillLevel = Schema.Struct({
  skillId: SkillId,
  level: Level,
  wantsToLearn: Schema.Boolean,
});
export type SkillLevel = typeof SkillLevel.Type;

export const TeamDetail = Schema.Struct({
  ...Team.fields,
  skills: Schema.Array(Schema.Struct({ id: SkillId, name: Schema.String })),
  assignedUserIds: Schema.Array(Schema.String),
  levels: Schema.Array(
    Schema.Struct({ userId: Schema.String, ...SkillLevel.fields }),
  ),
});

export const TeamPage = Schema.Struct({
  team: TeamDetail,
  members: Schema.Array(
    Schema.Struct({ userId: Schema.String, name: Schema.String }),
  ),
});
export type TeamPage = typeof TeamPage.Type;

export const MAX_LEVEL_ENTRIES_PER_SAVE = 1000;

export const LevelEntry = Schema.Struct({
  skillId: Schema.String,
  level: Schema.Finite,
  wantsToLearn: Schema.Boolean,
} satisfies Record<keyof typeof SkillLevel.fields, Schema.Top>);
export type LevelEntry = typeof LevelEntry.Type;

const ReleasedFeatures = Schema.Struct(
  Record.map(FEATURE_FLAG_REGISTRY, () => Schema.optionalKey(Schema.Boolean)),
);

export const Me = Schema.Struct({
  userId: Schema.String,
  name: Schema.String,
  canManage: Schema.Boolean,
  releasedFeatures: Schema.optionalKey(ReleasedFeatures),
});
export type Me = typeof Me.Type;

export const MemberList = Schema.Struct({
  members: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      email: Schema.String,
      role: Schema.Literals(["OWNER", "ADMIN", "MEMBER"]),
    }),
  ),
});
export type MemberList = typeof MemberList.Type;

const NameRequest = Schema.Struct({ name: Schema.String });
const Empty = Schema.Struct({});

export class CurrentSession extends Context.Service<
  CurrentSession,
  {
    readonly userId: string;
    readonly userName: string;
    readonly role: Role;
  }
>()("taimei/CurrentSession") {}

export class Authenticated extends HttpApiMiddleware.Service<
  Authenticated,
  { provides: CurrentSession }
>()("taimei/Authenticated", {
  error: [Unauthenticated, SessionChanged, SessionUnverified],
}) {}

export class ManagerOnly extends HttpApiMiddleware.Service<
  ManagerOnly,
  { requires: CurrentSession }
>()("taimei/ManagerOnly", { error: NotManager }) {}

const teamParams = { teamId: Schema.String };

export class MeGroup extends HttpApiGroup.make("me").add(
  HttpApiEndpoint.get("get", "/api/me", { success: Me }),
) {}

export class TeamsGroup extends HttpApiGroup.make("teams").add(
  HttpApiEndpoint.get("list", "/api/teams", { success: TeamList }),
  HttpApiEndpoint.get("get", "/api/teams/:teamId", {
    params: teamParams,
    success: TeamPage,
    error: [TeamNotFound, Unauthenticated],
  }),
) {}

export class MyLevelsGroup extends HttpApiGroup.make("myLevels").add(
  HttpApiEndpoint.put("saveMyLevels", "/api/teams/:teamId/my-levels", {
    params: teamParams,
    payload: Schema.Struct({
      levels: Schema.Array(LevelEntry).check(
        Schema.isMaxLength(MAX_LEVEL_ENTRIES_PER_SAVE),
      ),
    }),
    success: Empty,
    error: [TeamNotFound, SkillNotFound, NotAssigned, InvalidLevel],
  }),
) {}

export class TeamManagementGroup extends HttpApiGroup.make("teamManagement")
  .add(
    HttpApiEndpoint.post("create", "/api/teams", {
      payload: NameRequest,
      success: Schema.Struct({ id: Schema.String }),
      error: [InvalidName, DuplicateName],
    }),
    HttpApiEndpoint.patch("rename", "/api/teams/:teamId", {
      params: teamParams,
      payload: NameRequest,
      success: Empty,
      error: [TeamNotFound, InvalidName, DuplicateName],
    }),
    HttpApiEndpoint.delete("delete", "/api/teams/:teamId", {
      params: teamParams,
      success: Empty,
      error: TeamNotFound,
    }),
    HttpApiEndpoint.post("addSkill", "/api/teams/:teamId/skills", {
      params: teamParams,
      payload: NameRequest,
      success: Empty,
      error: [TeamNotFound, InvalidName, DuplicateName],
    }),
    HttpApiEndpoint.delete("removeSkill", "/api/skills/:skillId", {
      params: { skillId: Schema.String },
      success: Empty,
      error: SkillNotFound,
    }),
    HttpApiEndpoint.put("assign", "/api/teams/:teamId/assignments/:userId", {
      params: { ...teamParams, userId: Schema.String },
      success: Empty,
      error: [TeamNotFound, NotCompanyMember, Unauthenticated],
    }),
    HttpApiEndpoint.delete(
      "unassign",
      "/api/teams/:teamId/assignments/:userId",
      {
        params: { ...teamParams, userId: Schema.String },
        success: Empty,
        error: TeamNotFound,
      },
    ),
  )
  .middleware(ManagerOnly) {}

export class MembersGroup extends HttpApiGroup.make("members").add(
  HttpApiEndpoint.get("list", "/api/members", {
    success: MemberList,
    error: Unauthenticated,
  }),
) {}

export class SpaApi extends HttpApi.make("spa")
  .add(MeGroup)
  .add(TeamsGroup)
  .add(MyLevelsGroup)
  .add(TeamManagementGroup)
  .add(MembersGroup)
  .middleware(Authenticated) {}
