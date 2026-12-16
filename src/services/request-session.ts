import type { CompanyId, Member } from "@taimei-code/auth-client/consumer-api";
import type { AuthorizationContext } from "./authorization-context";
import type { CompanyContext } from "./company-context";
import type { CompanyTeamList } from "./company-team-list";

export type RequestSession = CompanyContext["Service"] &
  AuthorizationContext["Service"] & {
    readonly userName: string;
    readonly companyMembers: readonly Member[];
    readonly companyTeamListOf: (
      companyId: CompanyId,
    ) => CompanyTeamList["Service"];
  };
