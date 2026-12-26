import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export const fieldClassName = "w-full max-w-xs rounded-md border-input text-sm";

export const inputView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    id: string;
    label: string;
    value: string;
    onInput: (value: string) => M;
  }>,
): View.Element<M> =>
  View.build(
    h.input
      .attrs({
        id: config.id,
        type: "text",
        placeholder: config.label,
        "aria-label": config.label,
        required: "",
      })
      .class(fieldClassName)
      .value(config.value)
      .on("input", ({ value }) => config.onInput(value)),
    [],
  );

export const checkboxView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    id: string;
    label: string;
    accessibleName: string;
    isChecked: boolean;
    onToggle: (isChecked: boolean) => M;
  }>,
): View.Element<M> =>
  View.build(h.label.class("flex items-center gap-2"), [
    h.input
      .attrs({
        id: config.id,
        type: "checkbox",
        "aria-label": config.accessibleName,
      })
      .class("size-4 rounded border-input text-primary focus:ring-ring")
      .checked(config.isChecked)
      .on("change", ({ checked }) => config.onToggle(checked)),
    config.label,
  ]);
