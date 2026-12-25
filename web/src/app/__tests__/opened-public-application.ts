import { Effect, type Scope } from "effect";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { runOnTestHost } from "../../shared/__tests__/effect-ui-runners";
import { PublicApp, publicAppProps } from "../public/main";
import { PublicRoute } from "../public/route";

export const YEAR_AT_START = 2031;

const mountedApp = Effect.gen(function* () {
  yield* TestClock.setTime(Date.UTC(YEAR_AT_START, 5, 15, 12));
  const play = yield* HtmlPlay.make(PublicApp, publicAppProps);
  const { root } = play;
  const router = yield* Router.Router;
  yield* TestHost.settle;
  return {
    play,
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
