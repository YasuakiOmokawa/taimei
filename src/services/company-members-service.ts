import type { Member } from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";

export class CompanyMembers extends Context.Service<
  CompanyMembers,
  readonly Member[]
>()("taimei/src/services/CompanyMembers") {}
