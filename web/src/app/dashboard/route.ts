import { Schema } from "effect";
import { Route } from "effect/ui";

export const DASHBOARD_BASE = "/dashboard";

export const DashboardRoute = Route.union({
  Home: Route.make("/"),
  Teams: Route.make("/teams"),
  Team: Route.make("/teams/:teamId", { params: { teamId: Schema.String } }),
  Members: Route.make("/members"),
  NotFound: Route.make("/*"),
});
export type DashboardRoute = typeof DashboardRoute.Type;
