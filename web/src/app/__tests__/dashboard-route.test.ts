import { Option } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import { DASHBOARD_BASE, DashboardRoute } from "../dashboard/route";

const TEAM_ID = "11111111-1111-4111-8111-111111111111";

beforeAll(() => {
  DashboardRoute.setBase(DASHBOARD_BASE);
});

const routeOf = (pathname: string) =>
  Option.getOrUndefined(DashboardRoute.parse(pathname));

describe("application dashboard の route", () => {
  it.each([
    ["/dashboard", DashboardRoute.Home()],
    ["/dashboard/", DashboardRoute.Home()],
    ["/dashboard/teams", DashboardRoute.Teams()],
    ["/dashboard/teams/", DashboardRoute.Teams()],
    [
      `/dashboard/teams/${TEAM_ID}`,
      DashboardRoute.Team({ params: { teamId: TEAM_ID } }),
    ],
    ["/dashboard/members", DashboardRoute.Members()],
  ])("%s は dashboard の route になる", (pathname, route) => {
    expect(routeOf(pathname)).toEqual(route);
  });

  it.each(["/dashboard/no-such-page", `/dashboard/teams/${TEAM_ID}/skills`])(
    "%s は dashboard の route にならない",
    (pathname) => {
      expect(routeOf(pathname)?._tag).toBe("NotFound");
    },
  );

  it.each(["/dashboardx", "/privacy", "/"])(
    "%s は dashboard の route にならない",
    (pathname) => {
      expect(routeOf(pathname)).toBeUndefined();
    },
  );

  it("route から作った path は、同じ route に読み戻せる", () => {
    const routes = [
      DashboardRoute.Home(),
      DashboardRoute.Teams(),
      DashboardRoute.Team({ params: { teamId: TEAM_ID } }),
      DashboardRoute.Members(),
    ];

    expect(routes.map((route) => routeOf(DashboardRoute.print(route)))).toEqual(
      routes,
    );
  });
});
