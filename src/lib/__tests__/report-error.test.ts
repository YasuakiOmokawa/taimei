import { expect, it, vi } from "vitest";

const sendFailure = new Error("sentry down");

it.each<[string, (() => void) | undefined, Error[]]>([
  ["送り先が無ければ console.error に出すだけ", undefined, []],
  ["登録した送り先にも渡す", () => {}, []],
  [
    "送り先が throw しても throw せず、その失敗も console.error に出す",
    () => {
      throw sendFailure;
    },
    [sendFailure],
  ],
])("reportError は、%s", async (_, sending, alsoLogged) => {
  vi.resetModules();
  const { reportError, sendErrorReportsTo } = await import("../report-error");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  logged.mockClear();
  const send = vi.fn(sending);
  if (sending) {
    sendErrorReportsTo(send);
  }
  const error = new Error("boom");

  reportError(error);

  expect(send.mock.calls).toEqual(sending ? [[error]] : []);
  expect(logged.mock.calls).toEqual([[error], ...alsoLogged.map((e) => [e])]);
});
