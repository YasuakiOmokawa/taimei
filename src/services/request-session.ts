import type {
  CompanyId,
  Member,
  Role,
} from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";
import type { CompanyTeamList } from "./company-team-list";

export class CompanyContext extends Context.Service<
  CompanyContext,
  { readonly companyId: CompanyId }
>()("taimei/src/services/CompanyContext") {}

export class AuthorizationContext extends Context.Service<
  AuthorizationContext,
  { readonly userId: string; readonly role: Role }
>()("taimei/src/services/AuthorizationContext") {}

export class CompanyMembers extends Context.Service<
  CompanyMembers,
  readonly Member[]
>()("taimei/src/services/CompanyMembers") {}

export type RequestSession = CompanyContext["Service"] &
  AuthorizationContext["Service"] & {
    readonly userName: string;
    readonly companyMembers: readonly Member[];
    readonly companyTeamList: CompanyTeamList["Service"];
  };

const CAN_MANAGE_BY_ROLE: Record<Role, boolean> = {
  OWNER: true,
  ADMIN: true,
  MEMBER: false,
};

export const isManager = (role: Role) => CAN_MANAGE_BY_ROLE[role];
