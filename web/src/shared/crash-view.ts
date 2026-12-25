import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { CRASH_MESSAGE, CRASH_STYLE } from "./crash-message";

export const crashView = <M>(
  _failure: unknown,
  h: Html.H<M>,
): View.Element<M> =>
  View.build(h.div.attr("role", "alert").style(CRASH_STYLE), [CRASH_MESSAGE]);
