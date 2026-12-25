import { Effect, type Scope } from "effect";
import { Router } from "effect/ui";
import { HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { type Mock, vi } from "vitest";
import type { ChangedByMutation } from "../../dashboard/changed-by-mutation";
import * as Mutation from "../../dashboard/mutation";
import { runOnTestHost } from "../../shared/__tests__/effect-ui-runners";
import { SpaHttpClient } from "../../shared/spa-http-client";
import { DashboardApp } from "../dashboard/main";
import { DASHBOARD_BASE, DashboardRoute } from "../dashboard/route";

const ORIGIN = "https://app.example.com";

type StubbedWindow = Readonly<{
  location: Readonly<{
    assign: Mock<(href: string) => void>;
    reload: Mock<() => void>;
  }>;
  scrollTo: Mock<(options: ScrollToOptions) => void>;
  confirm: Mock<(message: string) => boolean>;
}>;

const stubWindow = (href: string): StubbedWindow => {
  const { pathname, search } = new URL(href, ORIGIN);
  const location = {
    href: `${ORIGIN}${href}`,
    origin: ORIGIN,
    pathname,
    search,
    assign: vi.fn(),
    reload: vi.fn(),
  };
  const scrollTo = vi.fn();
  const confirm = vi.fn((_message: string) => true);
  vi.stubGlobal("window", { location, scrollTo, confirm });
  return { location, scrollTo, confirm };
};

const openedOn = (
  history: ReturnType<typeof Router.memoryHistory>,
  browser: StubbedWindow,
) =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(
      DashboardApp,
      Router.props(DashboardRoute),
    );
    const { navigate } = yield* Router.Router;
    yield* TestHost.settle;
    return {
      play,
      browser,
      history,
      settle: TestHost.settle,
      enter: (href: string) =>
        navigate(href).pipe(Effect.andThen(TestHost.settle)),
      reflect: (changed: ChangedByMutation) =>
        Effect.sync(() =>
          play.root.send({
            _tag: "EndedMutation",
            sent: Mutation.Sent.CreateTeam({ name: "更新" }),
            outcome: Mutation.Outcome.Succeeded({ changed }),
          }),
        ).pipe(Effect.andThen(TestHost.settle)),
      submit: (sent: Mutation.Sent) =>
        Effect.sync(() =>
          play.root.send({ _tag: "SubmittedMutation", sent }),
        ).pipe(Effect.andThen(TestHost.settle)),
      text: () => play.root.text(),
      title: () => play.root.head().title,
      model: () => {
        const model = play.root.model();
        if (model === undefined) {
          throw new Error("application dashboard が mount されていない");
        }
        return model;
      },
    };
  });

export type OpenedDashboard = Effect.Success<ReturnType<typeof openedOn>>;

export const withDashboardAt = <A, E>(
  href: string,
  body: (
    dashboard: OpenedDashboard,
  ) => Effect.Effect<A, E, Scope.Scope | TestHost.TestHost>,
) => {
  DashboardRoute.setBase(DASHBOARD_BASE);
  const history = Router.memoryHistory(href);
  return runOnTestHost(
    openedOn(history, stubWindow(href)).pipe(
      Effect.flatMap(body),
      Effect.provide([
        Router.memory({ routes: DashboardRoute, history }),
        SpaHttpClient.layer(ORIGIN),
      ]),
    ),
  );
};
