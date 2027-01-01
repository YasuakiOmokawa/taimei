import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { cardView } from "../shared/ui/card-view";

export const sectionFooterView = <M>(
  h: Html.H<M>,
  ...children: ReadonlyArray<View.Input<M>>
) => h.div.class("space-y-2 border-t px-6 py-4").children(...children);

export const sectionView = <M>(
  h: Html.H<M>,
  heading: Readonly<{ title: string; description?: string }>,
  ...children: ReadonlyArray<View.Input<M>>
) =>
  cardView(
    h,
    h.div
      .class("space-y-1 p-6 pb-4")
      .children(
        h.h2.class("font-semibold").children(heading.title),
        heading.description !== undefined &&
          h.p
            .class("text-sm text-muted-foreground")
            .children(heading.description),
      ),
    ...children,
  );
