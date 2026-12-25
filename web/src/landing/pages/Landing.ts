import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ArrowRight, Menu, X } from "lucide";
import { SIGN_IN_PATH } from "../../shared/sign-in-path";
import { SERVICE_NAME, serviceLogoView } from "../../shared/ui/brand-view";
import { buttonView, externalLinkView } from "../../shared/ui/button-view";

const SERVICES = [
  { title: "癒し", description: "忙しい現代人にやすらぎを。" },
  { title: "収入アップ", description: "フリーランスで年収1000万円。" },
  { title: "斧投げ", description: "物理的にマサカリを投げよう。" },
];

const LandingMessage = UiSchema.TaggedEnum({
  ClickedLogo: {},
  ClickedMenuButton: {},
  ClickedMenuSignInLink: {},
});
type LandingMessage = typeof LandingMessage.Type;

export const ScrollToTop = Command.make("ScrollToTop", {}, () =>
  Effect.sync(() => window.scrollTo({ top: 0, behavior: "instant" })),
);

const menuView = (h: Html.H<LandingMessage>) =>
  h.div.class("md:hidden border-t").children(
    h.nav.class("container flex flex-col py-4").children(
      externalLinkView(h, {
        label: "ログイン",
        href: SIGN_IN_PATH,
        look: "menuNav",
        onClick: LandingMessage.ClickedMenuSignInLink(),
      }),
    ),
  );

const headerView = (
  h: Html.H<LandingMessage>,
  isMenuOpen: boolean,
  landingHref: string,
) =>
  h.header
    .class(
      "sticky top-0 z-40 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60",
    )
    .children(
      h.div
        .class(
          "container flex h-16 lg:h-20 items-center justify-between max-w-7xl mx-auto",
        )
        .children(
          h.a
            .attr("href", landingHref)
            .class("flex items-center gap-2 font-bold text-xl lg:text-2xl")
            .on("click", ({ meta, ctrl, shift, alt }) =>
              meta || ctrl || shift || alt
                ? undefined
                : LandingMessage.ClickedLogo(),
            )
            .children(serviceLogoView(h)),
          h.nav.class("hidden md:flex gap-8").children(
            externalLinkView(h, {
              label: "ログイン",
              href: SIGN_IN_PATH,
              look: "headerNav",
            }),
          ),
          buttonView(h, {
            label: "メニュー",
            look: "ghostIconBelowMd",
            icon: isMenuOpen ? X : Menu,
            onClick: LandingMessage.ClickedMenuButton(),
          }),
        ),
      isMenuOpen && menuView(h),
    );

const heroCopyView = (h: Html.H<LandingMessage>) =>
  h.div.class("flex flex-col justify-center space-y-4 lg:space-y-6").children(
    h.div
      .class("space-y-2 lg:space-y-4")
      .children(
        h.h1
          .class(
            "text-3xl font-bold tracking-tighter sm:text-4xl md:text-5xl lg:text-6xl",
          )
          .children("心安らかな", h.br, "ソリューション"),
        h.p
          .class("max-w-[600px] text-muted-foreground md:text-xl lg:text-2xl")
          .children(`それが ${SERVICE_NAME}`),
      ),
    h.div.class("flex flex-col gap-2 min-[400px]:flex-row").children(
      externalLinkView(h, {
        label: `${SERVICE_NAME} を試す`,
        href: SIGN_IN_PATH,
        look: "primaryHero",
        trailingIcon: ArrowRight,
      }),
    ),
  );

const heroImageView = (h: Html.H<LandingMessage>) =>
  h.div.class("flex justify-center lg:justify-end").children(
    h.img
      .attrs({
        src: "/icons/hero-image.webp",
        width: "600",
        height: "600",
        alt: "ヒーローイメージ",
      })
      .class(
        "mx-auto aspect-square overflow-hidden rounded-xl object-cover lg:w-full lg:max-w-[600px]",
      ),
  );

const heroView = (h: Html.H<LandingMessage>) =>
  h.section
    .class("w-full py-12 md:py-24 lg:py-32")
    .children(
      h.div
        .class("container px-4 md:px-6 max-w-7xl mx-auto")
        .children(
          h.div
            .class("grid gap-6 lg:grid-cols-2 lg:gap-16 xl:gap-24 items-center")
            .children(heroCopyView(h), heroImageView(h)),
        ),
    );

const serviceCardView = (
  h: Html.H<LandingMessage>,
  service: (typeof SERVICES)[number],
  position: number,
) =>
  h.div
    .key(service.title)
    .class(
      "flex flex-col items-center space-y-4 rounded-lg border p-6 lg:p-8 shadow-sm bg-background hover:shadow-md transition-shadow",
    )
    .children(
      h.div
        .class(
          "h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center",
        )
        .children(
          h.span
            .class("text-2xl font-bold text-primary")
            .children(String(position)),
        ),
      h.h3.class("text-xl lg:text-2xl font-bold").children(service.title),
      h.p
        .class("text-muted-foreground text-center text-base lg:text-lg")
        .children(service.description),
      externalLinkView(h, {
        label: "詳細を見る",
        href: `/service/${position}`,
        look: "linkInCard",
      }),
    );

const servicesHeadingView = (h: Html.H<LandingMessage>) =>
  h.div
    .class(
      "flex flex-col items-center justify-center space-y-4 text-center mb-10 lg:mb-16",
    )
    .children(
      h.div
        .class("space-y-2 lg:space-y-4")
        .children(
          h.h2
            .class(
              "text-3xl font-bold tracking-tighter md:text-4xl lg:text-5xl",
            )
            .children(`${SERVICE_NAME} でできること`),
          h.p
            .class("max-w-[700px] text-muted-foreground md:text-xl lg:text-2xl")
            .children("全人類待望のサービスです"),
        ),
    );

const servicesView = (h: Html.H<LandingMessage>) =>
  h.section
    .attr("id", "service")
    .class("w-full py-12 md:py-24 lg:py-32 bg-muted/50")
    .children(
      h.div
        .class("container px-4 md:px-6 max-w-7xl mx-auto")
        .children(
          servicesHeadingView(h),
          h.div
            .class("mx-auto grid max-w-6xl gap-8 py-8 md:grid-cols-3 lg:gap-12")
            .children(
              SERVICES.map((service, index) =>
                serviceCardView(h, service, index + 1),
              ),
            ),
        ),
    );

const footerView = (
  h: Html.H<LandingMessage>,
  privacyHref: string,
  currentYear: number,
) =>
  h.footer
    .class("w-full border-t bg-background py-8 lg:py-12")
    .children(
      h.div
        .class("container px-4 md:px-6 max-w-7xl mx-auto")
        .children(
          h.div
            .class("mt-8 border-t pt-8 space-y-2 text-center")
            .children(
              h.a
                .attr("href", privacyHref)
                .class(
                  "text-sm text-muted-foreground underline underline-offset-4",
                )
                .children("プライバシーポリシー"),
              h.p
                .class("text-sm text-muted-foreground")
                .children(
                  `© ${currentYear} ${SERVICE_NAME} All rights reserved.`,
                ),
            ),
        ),
    );

export const LandingPage = Html.component({
  name: "LandingPage",
  props: Schema.Struct({
    landingHref: Schema.String,
    privacyHref: Schema.String,
    currentYear: Schema.Int,
  }),
  model: Schema.Struct({ isMenuOpen: Schema.Boolean }),
  message: LandingMessage,
}).make({
  init: () => ({ isMenuOpen: false }),
  update: {
    ClickedLogo: ($) =>
      $.evolve({ isMenuOpen: false }).run(
        ScrollToTop.make().pipe(Command.asNoop),
      ),
    ClickedMenuButton: ($) => $.evolve({ isMenuOpen: !$.model.isMenuOpen }),
    ClickedMenuSignInLink: ($) => $.evolve({ isMenuOpen: false }),
  },
  view: (h, { isMenuOpen }) =>
    h.div
      .class("flex min-h-screen flex-col")
      .children(
        headerView(h, isMenuOpen, h.props.landingHref),
        h.main.class("flex-1").children(heroView(h), servicesView(h)),
        footerView(h, h.props.privacyHref, h.props.currentYear),
      ),
});
