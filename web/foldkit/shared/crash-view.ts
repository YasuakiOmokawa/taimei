import type { Document, HtmlBuilder } from "foldkit/html";
import type { CrashContext } from "foldkit/runtime";
import { CRASH_MESSAGE, CRASH_STYLE } from "../../src/shared/crash-message";
import { SERVICE_NAME } from "./ui/brand-view";

export const crashView = <Model, Message>(
  _context: CrashContext<Model, Message>,
  h: HtmlBuilder<never>,
): Document => ({
  title: SERVICE_NAME,
  body: h.div([h.Role("alert"), h.Style(CRASH_STYLE)], [CRASH_MESSAGE]),
});
