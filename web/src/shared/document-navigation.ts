import { Effect } from "effect";
import { Command } from "effect/ui";
import { AUTH_PATHS } from "../../../src/auth-paths";

const documentsBeingLeft = new WeakSet<Location>();

const leavingOnce = (leave: (location: Location) => void) =>
  Effect.sync(() => {
    const { location } = window;
    if (!documentsBeingLeft.has(location)) {
      documentsBeingLeft.add(location);
      leave(location);
    }
  });

export const LeaveToSignIn = Command.make("LeaveToSignIn", {}, () =>
  leavingOnce((location) =>
    location.assign(
      `${AUTH_PATHS.signIn}?callbackUrl=${encodeURIComponent(`${location.pathname}${location.search}`)}`,
    ),
  ),
);

export const ReloadDocument = Command.make("ReloadDocument", {}, () =>
  leavingOnce((location) => location.reload()),
);

export const reloadIfRestoredWhileLeaving = () => {
  if (documentsBeingLeft.delete(window.location)) {
    window.location.reload();
  }
};

export const ScrollToTop = Command.make("ScrollToTop", {}, () =>
  Effect.sync(() => window.scrollTo({ top: 0, behavior: "instant" })),
);
