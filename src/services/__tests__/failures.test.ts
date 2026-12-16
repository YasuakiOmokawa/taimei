import { DatabaseError } from "pg";
import { expect, it } from "vitest";
import { NotManager } from "@/src/spa-contract";
import {
  DbUnavailable,
  defectOf,
  failureOfDbError,
  isUnexpectedFailure,
  TeamServiceError,
} from "../failures";

const cause = new Error("connection refused");

it.each([new TeamServiceError({ cause }), new DbUnavailable({ cause })])(
  "DB の失敗 %s は原因の例外を報告する値にする",
  (failure) => {
    expect(defectOf(failure)).toBe(cause);
  },
);

it.each([
  [new TeamServiceError({ cause }), true],
  [new DbUnavailable({ cause }), true],
  [new NotManager(), false],
])("%s は予期しない失敗か: %s", (failure, unexpected) => {
  expect(isUnexpectedFailure(failure)).toBe(unexpected);
});

it("DB が答えた失敗 (drizzle が包んだ DatabaseError) は、commit していないので TeamServiceError にする", () => {
  const cause = new Error("Failed query", {
    cause: new DatabaseError("deadlock detected", 0, "error"),
  });

  expect(failureOfDbError(cause)).toEqual(new TeamServiceError({ cause }));
});

it("drizzle を通らない接続の失敗は、commit したか分からないので DbUnavailable にする", () => {
  const cause = new Error("connection refused");

  expect(failureOfDbError(cause)).toEqual(new DbUnavailable({ cause }));
});
