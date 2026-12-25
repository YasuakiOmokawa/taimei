import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { fieldClassName } from "./class-names";

type SelectLook = "field" | "levelSymbol";

const CLASS_BY_LOOK: Record<SelectLook, string> = {
  field: fieldClassName,
  levelSymbol: "rounded-md border-input font-symbol text-sm",
};

export const selectView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    id: string;
    label: string;
    value: string;
    options: ReadonlyArray<Readonly<{ value: string; label: string }>>;
    onChange: (value: string) => M;
    look: SelectLook;
  }>,
): View.Element<M> =>
  View.build(
    h.select
      .attrs({ id: config.id, "aria-label": config.label })
      .class(CLASS_BY_LOOK[config.look])
      .value(config.value)
      .on("change", ({ value }) => config.onChange(value)),
    config.options.map(({ value, label }) =>
      h.option.key(value).attr("value", value).children(label),
    ),
  );
