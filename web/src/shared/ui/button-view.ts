import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";
import { ExternalLink, type IconNode } from "lucide";
import { Submission } from "../submission";
import { buttonVariants, cn } from "./class-names";
import { iconView } from "./icon-view";

type IconButtonLook = "ghostIconBelowMd";
type SubmittingButtonLook = "primarySmall" | "destructiveOutlineSmall";
type ExternalLinkLook = "primaryHero" | "linkInCard" | "headerNav" | "menuNav";

const ICON_BUTTON_CLASS: Record<IconButtonLook, string> = {
  ghostIconBelowMd: cn(
    buttonVariants({ variant: "ghost", size: "icon" }),
    "md:hidden",
  ),
};

const EXTERNAL_LINK_CLASS: Record<ExternalLinkLook, string> = {
  primaryHero: cn(buttonVariants({ size: "lg" }), "text-base px-8 py-6"),
  linkInCard: cn(buttonVariants({ variant: "link", size: "lg" }), "mt-2"),
  headerNav: "text-base font-medium transition-colors hover:text-primary",
  menuNav: "py-2 text-sm font-medium transition-colors hover:text-primary",
};

const DISABLED_CLASS =
  "aria-disabled:pointer-events-none aria-disabled:opacity-50";

const SUBMITTING_BUTTON_CLASS: Record<SubmittingButtonLook, string> = {
  primarySmall: cn(buttonVariants({ size: "sm" }), DISABLED_CLASS),
  destructiveOutlineSmall: cn(
    buttonVariants({ variant: "outline", size: "sm" }),
    "shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive",
    DISABLED_CLASS,
  ),
};

const NEW_TAB_LINK_CLASS = cn(
  buttonVariants({ variant: "outline", size: "sm" }),
);

type IconButtonConfig<M> = Readonly<{
  look: IconButtonLook;
  label: string;
  icon: IconNode;
  onClick: M;
}>;

type SubmittingButtonConfig<M> = Readonly<{
  look: SubmittingButtonLook;
  label: string;
  accessibleName?: string;
  submission: Submission;
  isBlocked: boolean;
}> &
  (Readonly<{ type: "submit" }> | Readonly<{ type: "button"; onClick: M }>);

const iconButtonView = <M>(
  h: Html.H<M>,
  config: IconButtonConfig<M>,
): View.Element<M> =>
  View.build(
    Button(h, { onPress: config.onClick }).class(
      ICON_BUTTON_CLASS[config.look],
    ),
    [
      iconView(h, config.icon, "h-5 w-5"),
      h.span.class("sr-only").children(config.label),
    ],
  );

const submittingButtonView = <M>(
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

export const buttonView = <M>(
  h: Html.H<M>,
  config: IconButtonConfig<M> | SubmittingButtonConfig<M>,
): View.Element<M> =>
  config.look === "ghostIconBelowMd"
    ? iconButtonView(h, config)
    : submittingButtonView(h, config);

export const externalLinkView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    label: string;
    href: string;
    look: ExternalLinkLook;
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
      .class(NEW_TAB_LINK_CLASS),
    [
      config.label,
      iconView(h, ExternalLink),
      h.span.class("sr-only").children("(新しいタブで開きます)"),
    ],
  );
