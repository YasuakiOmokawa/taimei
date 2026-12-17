import type { Role } from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";

/** @effect-leakable-service */
export class AuthorizationContext extends Context.Service<
  AuthorizationContext,
  { readonly userId: string; readonly role: Role }
>()("taimei/src/services/AuthorizationContext") {}

const CAN_MANAGE_BY_ROLE: Record<Role, boolean> = {
  OWNER: true,
  ADMIN: true,
  MEMBER: false,
};

export const isManager = (role: Role) => CAN_MANAGE_BY_ROLE[role];
