import { Schema } from "effect";
import { Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { PRIVACY_TITLE, privacyView } from "../../privacy/pages/Privacy";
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
  props: Schema.Struct({ route: PublicRoute }),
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
      Landing: () => h.p.children("移行中"),
      Privacy: () => privacyView(h),
      NotFound: () => h.p.children("Not Found"),
    }),
});
