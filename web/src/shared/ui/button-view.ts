import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";
import { ExternalLink, type IconNode } from "lucide";
import { Submission } from "../submission";
import { iconView } from "./icon-view";

const BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const PRIMARY_CLASS = "bg-primary text-primary-foreground hover:bg-primary/90";
const OUTLINE_CLASS = "border border-input bg-background";
const ACCENT_ON_HOVER_CLASS = "hover:bg-accent hover:text-accent-foreground";
const SMALL_CLASS = "h-9 px-3 text-sm";
const LARGE_CLASS = "h-11 px-8";
const DISABLED_CLASS =
  "aria-disabled:pointer-events-none aria-disabled:opacity-50";

const SUBMITTING_BUTTON_CLASS = {
  primarySmall: `${BUTTON_CLASS} ${PRIMARY_CLASS} ${SMALL_CLASS} ${DISABLED_CLASS}`,
  destructiveOutlineSmall: `${BUTTON_CLASS} ${OUTLINE_CLASS} ${SMALL_CLASS} ${DISABLED_CLASS} shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive`,
};

const EXTERNAL_LINK_CLASS = {
  primaryHero: `${BUTTON_CLASS} ${PRIMARY_CLASS} ${LARGE_CLASS} py-6 text-base`,
  linkInCard: `${BUTTON_CLASS} ${LARGE_CLASS} mt-2 text-sm text-primary underline-offset-4 hover:underline`,
  headerNav: "text-base font-medium transition-colors hover:text-primary",
  menuNav: "py-2 text-sm font-medium transition-colors hover:text-primary",
};

type SubmittingButtonConfig<M> = Readonly<{
  look: keyof typeof SUBMITTING_BUTTON_CLASS;
  label: string;
  accessibleName?: string;
  submission: Submission;
  isBlocked: boolean;
}> &
  (Readonly<{ type: "submit" }> | Readonly<{ type: "button"; onClick: M }>);

export const iconButtonBelowMdView = <M>(
  h: Html.H<M>,
  config: Readonly<{ label: string; icon: IconNode; onClick: M }>,
): View.Element<M> =>
  View.build(
    Button(h, { onPress: config.onClick }).class(
      `${BUTTON_CLASS} ${ACCENT_ON_HOVER_CLASS} h-10 w-10 text-sm md:hidden`,
    ),
    [
      iconView(h, config.icon, "h-5 w-5"),
      h.span.class("sr-only").children(config.label),
    ],
  );

export const submittingButtonView = <M>(
  h: Html.H<M>,
  config: SubmittingButtonConfig<M>,
): View.Element<M> =>
  View.build(
    Button(h, {
      props: {
        type: config.type,
        disabled:
          config.isBlocked || Submission.is("Submitting")(config.submission),
        focusableWhenDisabled: true,
      },
      onPress: config.type === "button" ? config.onClick : undefined,
    })
      .class(SUBMITTING_BUTTON_CLASS[config.look])
      .attr("aria-label", config.accessibleName),
    [config.label],
  );

export const externalLinkView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    label: string;
    href: string;
    look: keyof typeof EXTERNAL_LINK_CLASS;
    trailingIcon?: IconNode;
    onClick?: M;
  }>,
): View.Element<M> => {
  const anchor = h.a
    .attrs({ href: config.href, rel: "external" })
    .class(EXTERNAL_LINK_CLASS[config.look]);
  return View.build(
    config.onClick === undefined ? anchor : anchor.on("click", config.onClick),
    [
      config.label,
      config.trailingIcon && iconView(h, config.trailingIcon, "ml-2 h-5 w-5"),
    ],
  );
};

export const newTabButtonLinkView = <M>(
  h: Html.H<M>,
  config: Readonly<{ label: string; href: string }>,
): View.Element<M> =>
  View.build(
    h.a
      .attrs({
        href: config.href,
        target: "_blank",
        rel: "noopener noreferrer",
      })
      .class(
        `${BUTTON_CLASS} ${OUTLINE_CLASS} ${ACCENT_ON_HOVER_CLASS} ${SMALL_CLASS}`,
      ),
    [
      config.label,
      iconView(h, ExternalLink),
      h.span.class("sr-only").children("(新しいタブで開きます)"),
    ],
  );
