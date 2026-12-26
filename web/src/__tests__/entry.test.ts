import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { requestsOnOpening } from "../app/__tests__/dashboard";
import { applicationForPath } from "../app/application-for-path";

const INDEX_HTML = readFileSync(
  path.join(import.meta.dirname, "../../index.html"),
  "utf8",
);

const [, earlyFetchScript = ""] =
  /<script>([^<]*taimeiEarlyFetches[^<]*(?:<[^/][^<]*)*)<\/script>/.exec(
    INDEX_HTML,
  ) ?? [];

const earlyFetchesAt = (pathname: string) => {
  const window: { taimeiEarlyFetches?: Map<string, unknown> } = {};
  new Function("location", "fetch", "window", earlyFetchScript)(
    { pathname },
    () => undefined,
    window,
  );
  return [...(window.taimeiEarlyFetches?.keys() ?? [])];
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ["/dashboard", ["/api/me", "/api/teams"]],
  ["/dashboard/", ["/api/me", "/api/teams"]],
  ["/dashboard/teams", ["/api/me", "/api/teams"]],
  ["/dashboard/teams/", ["/api/me", "/api/teams"]],
  ["/dashboard/teams/A", ["/api/me", "/api/teams/A"]],
  ["/dashboard/members", ["/api/me", "/api/members"]],
])(
  "%s は dashboard が受け、JS を待たずに始める取得 %j が、画面が最初に送る取得とちょうど同じ",
  async (pathname, requests) => {
    expect(applicationForPath(pathname)).toBe("dashboard");
    expect(earlyFetchesAt(pathname)).toEqual(requests);
    expect(await requestsOnOpening(pathname)).toEqual(requests);
  },
);

it.each(["/dashboard/no-such-page", "/dashboard/teams/A/skills"])(
  "dashboard の知らない path (%s) では、自分だけを取得し、先に始める取得は無い",
  async (pathname) => {
    expect(applicationForPath(pathname)).toBe("dashboard");
    expect(earlyFetchesAt(pathname)).toEqual([]);
    expect(await requestsOnOpening(pathname)).toEqual(["/api/me"]);
  },
);

it.each(["/", "/privacy", "/no-such-page", "/dashboardx", "/service/1"])(
  "%s は公開ページが受け、先に始める取得は無い",
  (pathname) => {
    expect(applicationForPath(pathname)).toBe("public");
    expect(earlyFetchesAt(pathname)).toEqual([]);
  },
);
