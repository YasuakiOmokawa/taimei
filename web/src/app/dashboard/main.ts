import { Array, Equal, Layer, Option, Schema } from "effect";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import * as Cache from "../../dashboard/cache-slot";
import * as Mutation from "../../dashboard/mutation";
import {
  Mutations,
  mutationAt,
  noMutations,
  onlySubmitting,
  withMutationAt,
} from "../../dashboard/mutations";
import { membersView } from "../../dashboard/pages/Members";
import { TeamPage, TeamPageEvents } from "../../dashboard/pages/Team";
import { TeamsPage, TeamsPageEvents } from "../../dashboard/pages/Teams";
import { crashView } from "../../shared/crash-view";
import {
  LeaveToSignIn,
  ReloadDocument,
  ScrollToTop,
} from "../../shared/document-navigation";
import { SERVICE_NAME } from "../../shared/ui/brand-view";
import {
  type CacheStep,
  Caches,
  emptyCaches,
  enterRoute,
  prefetchRoute,
  reflectChange,
  reflectFailure,
  settleLoad,
  teamCacheOf,
} from "./caches";
import { frameView, loadFailureView } from "./frame-view";
import { Load, LoadOutcome } from "./load";
import { DashboardRoute } from "./route";

const DashboardMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: DashboardRoute },
  HoveredLink: { route: DashboardRoute },
  EndedLoad: { outcome: LoadOutcome },
  SubmittedMutation: { sent: Mutation.Sent },
  EndedMutation: { sent: Mutation.Sent, outcome: Mutation.Outcome },
});

const DashboardModel = Schema.Struct({
  route: DashboardRoute,
  caches: Caches,
  mutations: Mutations,
});

const loadsOf = ({ loads }: CacheStep) =>
  Array.map(loads, (load) =>
    Command.map(Load.make(load), (outcome) =>
      DashboardMessage.EndedLoad({ outcome }),
    ),
  );

const leaveToSignIn = LeaveToSignIn.make().pipe(Command.asNoop);

const reloadDocument = ReloadDocument.make().pipe(Command.asNoop);

const goTo = (route: DashboardRoute) =>
  Router.push(DashboardRoute, route).pipe(Command.asNoop);

const teamRoute = (teamId: string) =>
  DashboardRoute.Team({ params: { teamId } });

const goAfterChange = (changed: Mutation.Changed, route: DashboardRoute) =>
  Mutation.Changed.match(changed, {
    TeamCreated: ({ teamId }) =>
      route._tag === "Teams" ? [goTo(teamRoute(teamId))] : [],
    Team: () => [],
    TeamDeleted: ({ teamId }) =>
      Equal.equals(route, teamRoute(teamId))
        ? [goTo(DashboardRoute.Teams())]
        : [],
    MyLevels: () => [],
  });

const teamHref = (teamId: string) => DashboardRoute.print(teamRoute(teamId));

const teamsInsteadOfHome = (route: DashboardRoute) =>
  route._tag === "Home"
    ? [
        Router.replace(DashboardRoute, DashboardRoute.Teams()).pipe(
          Command.asNoop,
        ),
      ]
    : [];

export const DashboardApp = Html.component({
  name: "DashboardApp",
  props: Schema.Struct({ route: DashboardRoute }),
  model: DashboardModel,
  message: DashboardMessage,
})
  .make({
    init: ($) => {
      const { route } = $.props;
      const step = enterRoute(route)(emptyCaches);
      return $.set({
        route,
        caches: step.caches,
        mutations: noMutations,
      }).run(...loadsOf(step), ...teamsInsteadOfHome(route));
    },
    update: {
      ChangedRoute: ($, { route }) => {
        const step = enterRoute(route)($.model.caches);
        const isSameRoute = Equal.equals(route, $.model.route);
        return $.set({
          route,
          caches: step.caches,
          mutations: isSameRoute
            ? $.model.mutations
            : onlySubmitting($.model.mutations),
        }).run(
          ...loadsOf(step),
          ...teamsInsteadOfHome(route),
          ...(isSameRoute ? [ScrollToTop.make().pipe(Command.asNoop)] : []),
        );
      },
      HoveredLink: ($, { route }) => {
        const step = prefetchRoute(route)($.model.caches);
        return $.evolve({ caches: step.caches }).run(...loadsOf(step));
      },
      EndedLoad: ($, { outcome }) =>
        LoadOutcome.match(outcome, {
          Settled: ({ load }) => {
            const step = settleLoad(load)($.model.caches);
            return $.evolve({ caches: step.caches }).run(...loadsOf(step));
          },
          RequiredSignIn: () => $.run(leaveToSignIn),
          ChangedSession: () => $.run(reloadDocument),
        }),
      SubmittedMutation: ($, { sent }) =>
        Option.match(
          Mutation.submit(mutationAt($.model.mutations, sent), sent),
          {
            onNone: () => $,
            onSome: ({ model, command }) =>
              $.evolve({
                mutations: (mutations) =>
                  withMutationAt(mutations, sent, model),
              }).run(
                Command.map(command, (outcome) =>
                  DashboardMessage.EndedMutation({ sent, outcome }),
                ),
              ),
          },
        ),
      EndedMutation: ($, { sent, outcome }) => {
        const { caches, mutations, route } = $.model;
        const settled = $.evolve({
          mutations: withMutationAt(
            mutations,
            sent,
            Mutation.settled(mutationAt(mutations, sent), outcome),
          ),
        });
        return Mutation.Outcome.match(outcome, {
          Succeeded: ({ changed }) => {
            const step = reflectChange(changed, route)(caches);
            return settled
              .evolve({ caches: step.caches })
              .run(...loadsOf(step), ...goAfterChange(changed, route));
          },
          Failed: () => {
            const step = reflectFailure(sent)(caches);
            return settled
              .evolve({ caches: step.caches })
              .run(...loadsOf(step));
          },
          Canceled: () => settled,
          RequiredSignIn: () => settled.run(leaveToSignIn),
          ChangedSession: () => settled.run(reloadDocument),
        });
      },
    },
    subscriptions: ({ model }) => [
      Router.subscription(DashboardRoute, model.route, (route) =>
        DashboardMessage.ChangedRoute({ route }),
      ),
    ],
    head: () => [Head.title(SERVICE_NAME)],
    view: (h, { route, caches, mutations }) =>
      Cache.match(caches.me, {
        onEmpty: () => h.text(""),
        onFailure: (failureMessage) => loadFailureView(h, failureMessage),
        onData: (me) =>
          frameView(
            h,
            { onHover: (route) => DashboardMessage.HoveredLink({ route }) },
            route,
            me,
            DashboardRoute.match(route, {
              Home: () => null,
              Teams: () =>
                TeamsPage(h, {
                  props: {
                    canManage: me.canManage,
                    teams: caches.teams,
                    creation: mutationAt(mutations, { _tag: "CreateTeam" }),
                    teamHref,
                  },
                  onEmit: TeamsPageEvents.match({
                    Submitted: ({ sent }) =>
                      DashboardMessage.SubmittedMutation({ sent }),
                    HoveredTeamLink: ({ teamId }) =>
                      DashboardMessage.HoveredLink({
                        route: teamRoute(teamId),
                      }),
                  }),
                  fallback: (failure) => crashView(failure, h),
                }),
              Team: ({ params: { teamId } }) =>
                TeamPage(h, {
                  key: teamId,
                  props: {
                    teamId,
                    myUserId: me.userId,
                    canManage: me.canManage,
                    team: teamCacheOf(caches, teamId),
                    mutations,
                    teamsHref: DashboardRoute.Teams.href(),
                  },
                  onEmit: TeamPageEvents.match({
                    Submitted: ({ sent }) =>
                      DashboardMessage.SubmittedMutation({ sent }),
                  }),
                  fallback: (failure) => crashView(failure, h),
                }),
              Members: () => membersView(h, caches.members),
              NotFound: () => h.p.children("Not Found"),
            }),
          ),
      }),
  })
  .pipe(Component.provide(Layer.merge(Load.layer, Mutation.layer)));
