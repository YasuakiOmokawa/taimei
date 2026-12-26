import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import {
  LeaveToSignIn,
  ReloadDocument,
  reloadIfRestoredWhileLeaving,
} from "../document-navigation";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ways = {
  ログイン: () => Effect.runSync(LeaveToSignIn.make().effect),
  読み直し: () => Effect.runSync(ReloadDocument.make().effect),
  復元: reloadIfRestoredWhileLeaving,
};

type Way = keyof typeof ways;

const SIGN_IN = "assign /auth?callbackUrl=%2Fdashboard%2Fteams%3Fpage%3D2";

it.each<[string, readonly Way[], readonly string[]]>([
  ["ログインへは、今の path と query を渡して移る", ["ログイン"], [SIGN_IN]],
  ["読み直しは 1 回だけ読み直す", ["読み直し", "読み直し"], ["reload"]],
  ["離れ始めた後の操作は何もしない", ["ログイン", "読み直し"], [SIGN_IN]],
  ["読み直した後のログインは何もしない", ["読み直し", "ログイン"], ["reload"]],
  [
    "離れる途中で bfcache から戻ると読み直し、もう一度離れられる",
    ["ログイン", "復元", "ログイン"],
    [SIGN_IN, "reload", SIGN_IN],
  ],
  ["離れていない document は、bfcache から戻っても読み直さない", ["復元"], []],
])("%s", (_, taken, expected) => {
  const happened: string[] = [];
  vi.stubGlobal("window", {
    location: {
      pathname: "/dashboard/teams",
      search: "?page=2",
      assign: (href: string) => happened.push(`assign ${href}`),
      reload: () => happened.push("reload"),
    },
  });

  for (const way of taken) {
    ways[way]();
  }

  expect(happened).toEqual(expected);
});
