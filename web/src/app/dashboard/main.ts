import { Schema } from "effect";
import { Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { SERVICE_NAME } from "../../shared/ui/brand-view";
import { DashboardRoute } from "./route";

const DashboardMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: DashboardRoute },
});

export const DashboardApp = Html.component({
  name: "DashboardApp",
  props: Schema.Struct({ route: DashboardRoute }),
  model: Schema.Struct({ route: DashboardRoute }),
  message: DashboardMessage,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: {
    ChangedRoute: ($, { route }) => $.set({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(DashboardRoute, model.route, (route) =>
      DashboardMessage.ChangedRoute({ route }),
    ),
  ],
  head: () => [Head.title(SERVICE_NAME)],
  view: (h) => h.p.children("移行中"),
});
