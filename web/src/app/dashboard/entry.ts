import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { crashView } from "../../shared/crash-view";
import { SpaHttpClient } from "../../shared/spa-http-client";
import { startedInRoot } from "../started-in-root";
import { DashboardApp } from "./main";
import { DASHBOARD_BASE, DashboardRoute } from "./route";

const sameOriginClient = Layer.unwrap(
  Effect.sync(() => SpaHttpClient.layer(window.location.origin)),
);

export const startedUntilFailure = startedInRoot({
  routes: DashboardRoute,
  base: DASHBOARD_BASE,
  props: Router.props(DashboardRoute),
  mount: (props, root) =>
    BrowserHost.mount(DashboardApp, props, root, { fallback: crashView }).pipe(
      Layer.provide(sameOriginClient),
    ),
});
