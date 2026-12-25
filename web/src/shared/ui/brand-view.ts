import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export const SERVICE_NAME = "Taimei";

export const serviceLogoView = <M>(h: Html.H<M>): View.Element<M> =>
  View.build(
    h.img
      .attrs({ src: "/icons/my-service-logo.png", alt: "myservicelogo" })
      .class("relative object-contain -z-10")
      .style({ width: "200px", height: "150px" }),
    [],
  );
