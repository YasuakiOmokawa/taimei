import { describe, expect, it } from "vitest";
import {
  type MembershipCheck as Check,
  MembershipCheck,
  mergeMembershipChecks,
} from "../membership-answer";

const unknown = (label: string) =>
  MembershipCheck.Unknown({ cause: new Error(label) });
const active = (...memberUserIds: string[]) =>
  MembershipCheck.Active({ memberUserIds });

describe("mergeMembershipChecks (分けて送った checkMemberships の答えを 1 つにする)", () => {
  it("どちらも Active なら、所属する人を順に連結した Active", () => {
    expect(mergeMembershipChecks(active("u_1"), active("u_2"))).toEqual(
      active("u_1", "u_2"),
    );
  });

  it.each([
    ["Deleted", MembershipCheck.Deleted()],
    ["NotFound", MembershipCheck.NotFound()],
  ])("どちらも %s なら、その答え", (_, check) => {
    expect(mergeMembershipChecks(check, check)).toEqual(check);
  });

  it.each<[string, Check]>([
    ["Active", active("u_1")],
    ["Deleted", MembershipCheck.Deleted()],
    ["NotFound", MembershipCheck.NotFound()],
    ["Unknown", unknown("second")],
  ])("前が Unknown なら、後ろが %s でも前の Unknown", (_, second) => {
    const first = unknown("first");

    expect(mergeMembershipChecks(first, second)).toBe(first);
  });

  it.each<[string, Check]>([
    ["Active", active("u_1")],
    ["Deleted", MembershipCheck.Deleted()],
    ["NotFound", MembershipCheck.NotFound()],
  ])("後ろだけが Unknown なら、前が %s でも後ろの Unknown", (_, first) => {
    const second = unknown("second");

    expect(mergeMembershipChecks(first, second)).toBe(second);
  });

  it.each<[Check, Check]>([
    [active("u_1"), MembershipCheck.Deleted()],
    [MembershipCheck.Deleted(), active("u_1")],
    [MembershipCheck.Deleted(), MembershipCheck.NotFound()],
    [MembershipCheck.NotFound(), active()],
  ])(
    "答えが食い違えば (%o と %o)、どちらも消す根拠にせず、2 つの tag を message に持つ Unknown",
    (first, second) => {
      const merged = mergeMembershipChecks(first, second);

      expect(merged._tag).toBe("Unknown");
      expect(merged).toMatchObject({
        cause: expect.objectContaining({
          message: expect.stringContaining(`${first._tag} と ${second._tag}`),
        }),
      });
    },
  );
});
