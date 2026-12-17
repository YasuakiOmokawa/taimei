import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";

/** @effect-leakable-service */
export class CompanyContext extends Context.Service<
  CompanyContext,
  { readonly companyId: CompanyId }
>()("taimei/src/services/CompanyContext") {}
