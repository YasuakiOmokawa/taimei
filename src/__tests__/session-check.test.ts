import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { sessionAnswerOf } from "@/src/__tests__/fake-auth-host";
import { COMPANY_A } from "@/src/services/__tests__/db/seed";
import {
  companyTeamListBackedBy,
  failureTag,
} from "@/src/services/__tests__/request";
import { sessionCheckOf } from "../app";
import { SessionVerdict } from "../auth";

const VERSION = "v1";
const MARK = `${COMPANY_A} u_1 ${VERSION}`;

const signedInWithCompany = () =>
  SessionVerdict.SignedIn({ answer: sessionAnswerOf(COMPANY_A) });

const signedInWithoutCompany = () =>
  SessionVerdict.SignedIn({
    answer: { ...sessionAnswerOf(COMPANY_A), currentCompany: null },
  });

const checkOf = (verdict: SessionVerdict, markOfPage?: string) => {
  const { check, mark } = sessionCheckOf(
    verdict,
    markOfPage,
    VERSION,
    companyTeamListBackedBy(),
  );
  const session = Result.isSuccess(check)
    ? {
        companyId: check.success.companyId,
        userId: check.success.userId,
        role: check.success.role,
      }
    : undefined;
  return { tag: failureTag(check), mark, session };
};

const SESSION_OF_ANSWER = {
  companyId: COMPANY_A,
  userId: "u_1",
  role: "ADMIN",
};

describe("session の判定から /api の検査への写し", () => {
  it("確かめられなかった (Unverified) 判定は、ページの印があっても SessionChanged にせず SessionUnverified で、印を持たない", () => {
    expect(
      checkOf(SessionVerdict.Unverified({ cause: new Error("down") }), MARK),
    ).toEqual({
      tag: "SessionUnverified",
      mark: undefined,
      session: undefined,
    });
  });

  it("sign in していない (NotSignedIn) 判定は Unauthenticated で、印を持たない", () => {
    expect(checkOf(SessionVerdict.NotSignedIn())).toEqual({
      tag: "Unauthenticated",
      mark: undefined,
      session: undefined,
    });
  });

  it("事業所の無い SignedIn 判定は Unauthenticated で、印を持たない", () => {
    expect(checkOf(signedInWithoutCompany(), MARK)).toEqual({
      tag: "Unauthenticated",
      mark: undefined,
      session: undefined,
    });
  });

  it("事業所のある SignedIn 判定は、ページの印が無ければ session を渡し、事業所と user と version の印を持つ", () => {
    expect(checkOf(signedInWithCompany())).toEqual({
      tag: "success",
      mark: MARK,
      session: SESSION_OF_ANSWER,
    });
  });

  it("事業所のある SignedIn 判定は、ページの印が同じなら session を渡す", () => {
    expect(checkOf(signedInWithCompany(), MARK)).toEqual({
      tag: "success",
      mark: MARK,
      session: SESSION_OF_ANSWER,
    });
  });

  it("事業所のある SignedIn 判定は、ページの印が違うと SessionChanged で、今の印を返す", () => {
    expect(checkOf(signedInWithCompany(), `${COMPANY_A} u_1 v0`)).toEqual({
      tag: "SessionChanged",
      mark: MARK,
      session: undefined,
    });
  });
});
