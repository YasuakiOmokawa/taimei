import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Me } from "../../../../src/spa-contract";
import { SERVICE_NAME } from "../../shared/ui/brand-view";
import { cn } from "../../shared/ui/class-names";
import { whenHovered } from "../../shared/when-hovered";
import { PublicRoute } from "../public/route";
import { DashboardRoute } from "./route";

const ACCOUNT_SETTINGS_PATH = "/auth/account";

type LinkEvents<M> = Readonly<{ onHover: (route: DashboardRoute) => M }>;

const navLinkView = <M>(
  h: Html.H<M>,
  { onHover }: LinkEvents<M>,
  config: Readonly<{
    label: string;
    route: DashboardRoute;
    isCurrent: boolean;
  }>,
) =>
  h.a
    .attrs({
      href: DashboardRoute.print(config.route),
      "aria-current": config.isCurrent ? "page" : undefined,
    })
    .class(
      cn("hover:text-foreground", {
        "text-foreground": config.isCurrent,
        "text-muted-foreground": !config.isCurrent,
      }),
    )
    .on("pointerenter", whenHovered(onHover(config.route)))
    .children(config.label);

const headerView = <M>(
  h: Html.H<M>,
  events: LinkEvents<M>,
  route: DashboardRoute,
  me: Me,
) =>
  h.header.class("sticky top-0 z-40 border-b bg-background").children(
    h.div.class("mx-auto flex h-14 max-w-5xl items-center gap-6 px-4").children(
      h.a
        .attr("href", DashboardRoute.Teams.href())
        .class("text-lg font-bold text-brand")
        .on("pointerenter", whenHovered(events.onHover(DashboardRoute.Teams())))
        .children(SERVICE_NAME),
      h.nav.class("flex gap-4 text-sm font-medium").children(
        navLinkView(h, events, {
          label: "チーム",
          route: DashboardRoute.Teams(),
          isCurrent: DashboardRoute.isAnyOf(["Teams", "Team"])(route),
        }),
        navLinkView(h, events, {
          label: "メンバー",
          route: DashboardRoute.Members(),
          isCurrent: DashboardRoute.isAnyOf(["Members"])(route),
        }),
      ),
      h.div.class("ml-auto flex items-center gap-4 text-sm").children(
        h.span.class("truncate").children(me.name),
        h.a
          .attrs({
            href: ACCOUNT_SETTINGS_PATH,
            target: "_blank",
            rel: "noopener noreferrer",
          })
          .class("text-muted-foreground underline-offset-4 hover:underline")
          .children("設定"),
      ),
    ),
  );

export const frameView = <M, R>(
  h: Html.H<M>,
  events: LinkEvents<M>,
  route: DashboardRoute,
  me: Me,
  page: View.Input<M, R>,
) =>
  h.div
    .class("flex min-h-screen flex-col")
    .children(
      headerView(h, events, route, me),
      h.main
        .class("mx-auto w-full max-w-5xl flex-1 p-6 md:p-12")
        .children(page),
      h.footer
        .class("mx-auto w-full max-w-5xl px-6 py-4")
        .children(
          h.a
            .attr("href", PublicRoute.Privacy.href())
            .class("text-xs text-muted-foreground underline underline-offset-4")
            .children("プライバシーポリシー"),
        ),
    );

export const loadFailureView = <M>(h: Html.H<M>, failureMessage: string) =>
  h.main
    .class("mx-auto max-w-5xl p-6 text-sm text-muted-foreground md:p-12")
    .children(failureMessage);
