import { expect, it } from "vitest";
import { agreedAnswer, MembershipCheck } from "../membership-answer";

const DELETED = MembershipCheck.Deleted();
const NOT_FOUND = MembershipCheck.NotFound();
const active = (...memberUserIds: string[]) =>
  MembershipCheck.Active({ memberUserIds });

it("分けて送った答えがそろえば 1 つの答えにし、所属する人は全部の答えから集める", () => {
  expect(agreedAnswer([DELETED, DELETED])).toEqual(DELETED);
  expect(agreedAnswer([NOT_FOUND])).toEqual(NOT_FOUND);
  expect(agreedAnswer([active("u_1"), active(), active("u_2", "u_3")])).toEqual(
    active("u_1", "u_2", "u_3"),
  );
});

it.each([
  [active("u_1"), DELETED, "Active と Deleted"],
  [DELETED, active("u_1"), "Deleted と Active"],
  [NOT_FOUND, active(), "NotFound と Active"],
])(
  "分けて送った答えが食い違えば、どちらも消す根拠にせず、分からないとする",
  (first, second, tags) => {
    expect(agreedAnswer([first, first, second])).toEqual(
      MembershipCheck.Unknown({
        cause: new Error(
          `checkMemberships の答えが、分けて送った要求の間で食い違った: ${tags}`,
        ),
      }),
    );
  },
);
