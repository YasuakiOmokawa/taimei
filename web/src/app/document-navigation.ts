import { Effect } from "effect";
import { Command } from "effect/ui";
import { leaveSpaToSignIn, reloadDocument } from "../shared/leave-spa";

export const LeaveToSignIn = Command.make("LeaveToSignIn", {}, () =>
  Effect.sync(leaveSpaToSignIn),
);

export const ReloadDocument = Command.make("ReloadDocument", {}, () =>
  Effect.sync(reloadDocument),
);

export const ScrollToTop = Command.make("ScrollToTop", {}, () =>
  Effect.sync(() => window.scrollTo({ top: 0, behavior: "instant" })),
);
