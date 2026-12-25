import type { Html } from "effect/ui/html";

export const whenHovered =
  <M>(message: M) =>
  ({ pointerType }: Pick<Html.PointerPayload, "pointerType">) =>
    pointerType === "touch" ? undefined : message;
