import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Context } from "effect";

// companyId は呼び手から受けず session から導出する (docs/adr/0002-company-data-scoping.md の D2)
/** @effect-leakable-service */
export class CompanyContext extends Context.Service<
  CompanyContext,
  { readonly companyId: CompanyId }
>()("taimei/src/services/CompanyContext") {}
