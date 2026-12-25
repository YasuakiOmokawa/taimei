import { Effect, Layer, Logger } from "effect";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { crashView } from "../../shared/crash-view";
import { PublicApp, publicAppProps } from "./main";
import { PublicRoute } from "./route";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("root element #root not found");
}

const mountInEmptiedRoot = Layer.unwrap(
  Effect.map(publicAppProps, (props) => {
    root.replaceChildren();
    return BrowserHost.mount(PublicApp, props, root, { fallback: crashView });
  }),
);

export const startedUntilFailure = Effect.runPromise(
  Layer.launch(
    mountInEmptiedRoot.pipe(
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
      Layer.provide(
        Logger.layer([Logger.withLeveledConsole(Logger.formatSimple)]),
      ),
    ),
  ),
);
