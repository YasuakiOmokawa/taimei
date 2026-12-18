import type {
  CompanyId,
  MembershipAnswer,
} from "@taimei-code/auth-client/consumer-api";
import { Data } from "effect";

export type MembershipCheck =
  | MembershipAnswer
  | { readonly _tag: "Unknown"; readonly cause: unknown };
export const MembershipCheck = Data.taggedEnum<MembershipCheck>();

export type CheckMemberships = (request: {
  readonly companyId: CompanyId;
  readonly userIds: readonly string[];
}) => Promise<MembershipCheck>;

export const mergeMembershipChecks = (
  first: MembershipCheck,
  second: MembershipCheck,
): MembershipCheck => {
  if (first._tag === "Unknown") {
    return first;
  }
  if (second._tag === "Unknown") {
    return second;
  }
  if (first._tag === "Active" && second._tag === "Active") {
    return MembershipCheck.Active({
      memberUserIds: [...first.memberUserIds, ...second.memberUserIds],
    });
  }
  if (first._tag === second._tag) {
    return first;
  }
  return MembershipCheck.Unknown({
    cause: new Error(
      `checkMemberships の答えが、分けて送った要求の間で食い違った: ${first._tag} と ${second._tag}`,
    ),
  });
};
