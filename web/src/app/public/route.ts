import { Route } from "effect/ui";

export const PublicRoute = Route.union({
  Landing: Route.make("/"),
  Privacy: Route.make("/privacy"),
  NotFound: Route.make("/*"),
});
export type PublicRoute = typeof PublicRoute.Type;
