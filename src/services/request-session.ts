import type {
  CompanyId,
  Member,
  Role,
} from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";

export class AuthorizationContext extends Context.Service<
  AuthorizationContext,
  { readonly userId: string; readonly role: Role }
>()("taimei/src/services/AuthorizationContext") {}

export class CompanyMembers extends Context.Service<
  CompanyMembers,
  readonly Member[]
>()("taimei/src/services/CompanyMembers") {}

export type RequestSession = AuthorizationContext["Service"] & {
  readonly companyId: CompanyId;
  readonly userName: string;
  readonly companyMembers: readonly Member[];
};

const CAN_MANAGE_BY_ROLE: Record<Role, boolean> = {
  OWNER: true,
  ADMIN: true,
  MEMBER: false,
};

export const isManager = (role: Role) => CAN_MANAGE_BY_ROLE[role];
