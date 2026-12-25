import { BrowserHost } from "effect/ui/html";
import { crashView } from "../../shared/crash-view";
import { startedInRoot } from "../started-in-root";
import { PublicApp, publicAppProps } from "./main";
import { PublicRoute } from "./route";

export const startedUntilFailure = startedInRoot({
  routes: PublicRoute,
  props: publicAppProps,
  mount: (props, root) =>
    BrowserHost.mount(PublicApp, props, root, { fallback: crashView }),
});
