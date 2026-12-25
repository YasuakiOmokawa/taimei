import { Effect, type Scope } from "effect";
import { Router } from "effect/ui";
import { TestHost } from "effect/ui/testing";
import { runOnTestHost } from "../../shared/__tests__/effect-ui-runners";
import { PublicApp } from "../public/main";
import { PublicRoute } from "../public/route";

const mountedApp = Effect.gen(function* () {
  const root = yield* TestHost.mount(PublicApp, Router.props(PublicRoute));
  const router = yield* Router.Router;
  yield* TestHost.settle;
  return {
    root,
    title: () => root.head().title,
    route: () => root.model()?.route,
    navigate: (href: string) =>
      router.navigate(href).pipe(Effect.andThen(TestHost.settle)),
  };
});

type OpenedApp = Effect.Success<typeof mountedApp>;

export const withPublicAppAt = <A, E>(
  url: string,
  body: (
    app: OpenedApp,
  ) => Effect.Effect<A, E, Scope.Scope | TestHost.TestHost>,
) =>
  runOnTestHost(
    mountedApp.pipe(
      Effect.flatMap(body),
      Effect.provide(Router.memory({ routes: PublicRoute, url })),
    ),
  );
