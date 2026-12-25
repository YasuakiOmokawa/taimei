import { readFileSync } from "node:fs";
import path from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withDashboardAt } from "../app/__tests__/opened-dashboard";
import {
  MEMBERS_ROUTE,
  stubApi,
  TEAM_ROUTE,
  TEAMS_ROUTE,
} from "../app/__tests__/stubbed-api";
import type { DashboardRoute } from "../app/dashboard/route";

const INDEX_HTML = readFileSync(
  path.join(import.meta.dirname, "../../index.html"),
  "utf8",
);

const earlyFetchScripts = [
  ...INDEX_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g),
]
  .map(([, body = ""]) => body)
  .filter((body) => body.includes("taimeiEarlyFetches"));

const startEarlyFetches = (
  pathname: string,
  fetch: (url: string) => Promise<Response>,
) => {
  const window: { taimeiEarlyFetches?: Map<string, Promise<Response>> } = {};
  for (const script of earlyFetchScripts) {
    new Function("location", "fetch", "window", script)(
      { pathname },
      fetch,
      window,
    );
  }
  return window.taimeiEarlyFetches ?? new Map<string, Promise<Response>>();
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web/index.html が JS を読む前に始める取得", () => {
  it.each([
    ["/dashboard", ["/api/me", "/api/teams"]],
    ["/dashboard/", ["/api/me", "/api/teams"]],
    ["/dashboard/teams", ["/api/me", "/api/teams"]],
    ["/dashboard/teams/", ["/api/me", "/api/teams"]],
    ["/dashboard/teams/t_1", ["/api/me", "/api/teams/t_1"]],
    ["/dashboard/members", ["/api/me", "/api/members"]],
    ["/", []],
    ["/privacy", []],
    ["/dashboards", []],
    ["/dashboard/no-such-page", []],
    ["/dashboard/teams/t_1/skills", []],
  ])("%s を開くと %j を取り始める", (pathname, earlyPaths) => {
    expect([
      ...startEarlyFetches(pathname, async () => new Response()).keys(),
    ]).toEqual(earlyPaths);
  });

  const PATH_BY_ROUTE = {
    Home: "/dashboard",
    Teams: TEAMS_ROUTE,
    Team: TEAM_ROUTE,
    Members: MEMBERS_ROUTE,
  } satisfies Record<Exclude<DashboardRoute["_tag"], "NotFound">, string>;

  it.each(Object.values(PATH_BY_ROUTE))(
    "%s の dashboard は、先に始めた取得をすべて使い、ほかの GET を送らない",
    async (pathname) => {
      const api = stubApi();
      const earlyFetches = startEarlyFetches(pathname, (url) =>
        fetch(`https://app.example.com${url}`),
      );
      const earlyPaths = api.getPaths();
      vi.stubGlobal("taimeiEarlyFetches", earlyFetches);

      await withDashboardAt(pathname, () => Effect.void);

      expect({
        unused: [...earlyFetches.keys()],
        all: api.getPaths(),
      }).toEqual({ unused: [], all: earlyPaths });
      expect(earlyPaths).toHaveLength(2);
    },
  );
});
