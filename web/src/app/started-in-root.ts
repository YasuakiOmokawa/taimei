import { Effect, Layer, Logger } from "effect";
import type { Router } from "effect/ui";
import { BrowserRouter } from "effect/ui/html";
import { reloadIfRestoredWhileLeaving } from "../shared/document-navigation";

type InRoot<Props> = Pick<BrowserRouter.Options, "routes" | "base"> & {
  readonly props: Effect.Effect<Props, never, Router.Services>;
  readonly mount: (
    props: Props,
    root: HTMLElement,
  ) => Layer.Layer<never, never, Router.Services>;
};

export const startedInRoot = <Props>({
  props,
  mount,
  ...router
}: InRoot<Props>) => {
  const root = document.getElementById("root");
  if (root === null) {
    throw new Error("root element #root not found");
  }
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      reloadIfRestoredWhileLeaving();
    }
  });
  const mountInEmptiedRoot = Layer.unwrap(
    Effect.map(props, (ready) => {
      root.replaceChildren();
      return mount(ready, root);
    }),
  );
  return Effect.runPromise(
    Layer.launch(
      mountInEmptiedRoot.pipe(
        Layer.tap(() =>
          Effect.sync(() => root.removeAttribute("data-prerendered-path")),
        ),
        Layer.provide(
          BrowserRouter.layer({
            ...router,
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
};
