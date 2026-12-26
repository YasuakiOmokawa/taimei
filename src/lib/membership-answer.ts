import type {
  CompanyId,
  MembershipAnswer,
} from "@taimei-code/auth-client/consumer-api";
import { type Array, Data } from "effect";

export type MembershipCheck =
  | MembershipAnswer
  | { readonly _tag: "Unknown"; readonly cause: unknown };
export const MembershipCheck = Data.taggedEnum<MembershipCheck>();

export type CheckMemberships = (request: {
  readonly companyId: CompanyId;
  readonly userIds: readonly string[];
}) => Promise<MembershipCheck>;

export const agreedAnswer = (
  answers: Array.NonEmptyReadonlyArray<MembershipAnswer>,
): MembershipCheck => {
  const [first] = answers;
  const different = answers.find(({ _tag }) => _tag !== first._tag);
  if (different) {
    return MembershipCheck.Unknown({
      cause: new Error(
        `checkMemberships の答えが、分けて送った要求の間で食い違った: ${first._tag} と ${different._tag}`,
      ),
    });
  }
  return first._tag === "Active"
    ? MembershipCheck.Active({
        memberUserIds: answers.flatMap((answer) =>
          answer._tag === "Active" ? answer.memberUserIds : [],
        ),
      })
    : first;
};
