import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { crashView } from "../../shared/crash-view";
import { PublicApp } from "./main";
import { PublicRoute } from "./route";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("root element #root not found");
}
root.replaceChildren();

Effect.runFork(
  Layer.launch(
    BrowserHost.mount(PublicApp, Router.props(PublicRoute), root, {
      fallback: crashView,
    }).pipe(
      Layer.tap(() =>
        Effect.sync(() => root.removeAttribute("data-prerendered-path")),
      ),
      Layer.provide(
        BrowserRouter.layer({
          routes: PublicRoute,
          announce: false,
          focus: false,
          restore: false,
        }),
      ),
    ),
  ),
);
