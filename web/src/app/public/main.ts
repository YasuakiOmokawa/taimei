import { DateTime, Effect, Schema } from "effect";
import { Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { LandingPage } from "../../landing/pages/Landing";
import { PRIVACY_TITLE, privacyView } from "../../privacy/pages/Privacy";
import { crashView } from "../../shared/crash-view";
import { SERVICE_NAME } from "../../shared/ui/brand-view";
import { PublicRoute } from "./route";

const PublicMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: PublicRoute },
});

const TITLE_BY_ROUTE: Record<PublicRoute["_tag"], string> = {
  Landing: SERVICE_NAME,
  Privacy: PRIVACY_TITLE,
  NotFound: SERVICE_NAME,
};

export const PublicApp = Html.component({
  name: "PublicApp",
  props: Schema.Struct({ route: PublicRoute, currentYear: Schema.Int }),
  model: Schema.Struct({ route: PublicRoute }),
  message: PublicMessage,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: {
    ChangedRoute: ($, { route }) => $.set({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(PublicRoute, model.route, (route) =>
      PublicMessage.ChangedRoute({ route }),
    ),
  ],
  head: ({ model }) => [Head.title(TITLE_BY_ROUTE[model.route._tag])],
  view: (h, { route }) =>
    PublicRoute.match(route, {
      Landing: () =>
        LandingPage(h, {
          props: {
            landingHref: PublicRoute.Landing.href(),
            privacyHref: PublicRoute.Privacy.href(),
            currentYear: h.props.currentYear,
          },
          fallback: (failure) => crashView(failure, h),
        }),
      Privacy: () => privacyView(h),
      NotFound: () => h.p.children("Not Found"),
    }),
});

export const publicAppProps = Effect.all({
  route: Router.currentRoute(PublicRoute),
  currentYear: Effect.map(DateTime.nowAsDate, (now) => now.getFullYear()),
});
