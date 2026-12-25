import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

const CARD_MESSAGE_CLASS =
  "px-6 py-10 text-center text-sm text-muted-foreground";

export const cardView = <M>(
  h: Html.H<M>,
  ...children: ReadonlyArray<View.Input<M>>
): View.Element<M> =>
  View.build(
    h.div.class(
      "rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden",
    ),
    children,
  );

export const cardMessageView = <M>(
  h: Html.H<M>,
  text: string,
): View.Element<M> => View.build(h.p.class(CARD_MESSAGE_CLASS), [text]);

export const cardLoadingView = <M>(h: Html.H<M>): View.Element<M> =>
  View.build(
    h.p
      .attrs({ role: "status", "aria-live": "polite" })
      .class(CARD_MESSAGE_CLASS),
    ["読み込み中…"],
  );
