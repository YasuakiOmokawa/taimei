import { Effect } from "effect";
import { Router } from "effect/ui";
import { HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { beforeAll, expect, it } from "vitest";
import { runOnTestHost } from "../../shared/__tests__/effect-ui-runners";
import { DashboardApp } from "../dashboard/main";
import { DASHBOARD_BASE, DashboardRoute } from "../dashboard/route";

beforeAll(() => {
  DashboardRoute.setBase(DASHBOARD_BASE);
});

it("骨組みの間は、どの route でも、置き場の文言を出す", async () => {
  const shown = await runOnTestHost(
    Effect.gen(function* () {
      const { root } = yield* HtmlPlay.make(
        DashboardApp,
        Router.props(DashboardRoute),
      );
      const { navigate } = yield* Router.Router;
      yield* navigate("/dashboard/members").pipe(
        Effect.andThen(TestHost.settle),
      );
      return {
        route: root.model()?.route._tag,
        title: root.head().title,
        text: root.text(),
      };
    }).pipe(
      Effect.provide(
        Router.memory({
          routes: DashboardRoute,
          url: "/dashboard",
        }),
      ),
    ),
  );

  expect(shown).toEqual({ route: "Members", title: "Taimei", text: "移行中" });
});
