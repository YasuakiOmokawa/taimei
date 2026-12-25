import { Router } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { crashView } from "../../shared/crash-view";
import { startedInRoot } from "../started-in-root";
import { DashboardApp } from "./main";
import { DASHBOARD_BASE, DashboardRoute } from "./route";

export const startedUntilFailure = startedInRoot({
  routes: DashboardRoute,
  base: DASHBOARD_BASE,
  props: Router.props(DashboardRoute),
  mount: (props, root) =>
    BrowserHost.mount(DashboardApp, props, root, { fallback: crashView }),
});
