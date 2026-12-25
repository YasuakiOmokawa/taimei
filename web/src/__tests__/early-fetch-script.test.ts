import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const INDEX_HTML = readFileSync(
  path.join(import.meta.dirname, "../../index.html"),
  "utf8",
);

const earlyFetchScripts = [
  ...INDEX_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g),
]
  .map(([, body = ""]) => body)
  .filter((body) => body.includes("taimeiEarlyFetches"));

const earlyPathsAt = (pathname: string) => {
  const window: { taimeiEarlyFetches?: Map<string, Promise<Response>> } = {};
  for (const script of earlyFetchScripts) {
    new Function("location", "fetch", "window", script)(
      { pathname },
      async () => new Response(),
      window,
    );
  }
  return [...(window.taimeiEarlyFetches?.keys() ?? [])];
};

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
  ])("%s を開くと %j を取り始める", (pathname, earlyPaths) => {
    expect(earlyPathsAt(pathname)).toEqual(earlyPaths);
  });
});
