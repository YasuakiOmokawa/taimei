import { Record } from "effect";
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { IconNode } from "lucide";

const LUCIDE_SVG_ATTRIBUTES = {
  xmlns: "http://www.w3.org/2000/svg",
  width: "24",
  height: "24",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
} as const;

export const iconView = <M>(
  h: Html.H<M>,
  icon: IconNode,
  className?: string,
): View.Element<M> =>
  View.build(
    h.svg.attrs(LUCIDE_SVG_ATTRIBUTES).class(className),
    icon.map(([tag, attributes]) =>
      h.el(tag).attrs(Record.map(attributes, String)),
    ),
  );
