import { Array, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Me, type Team, TeamList } from "../../../../src/spa-contract";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { whenHovered } from "../../shared/when-hovered";
import * as Cache from "../cache-slot";
import * as Mutation from "../mutation";
import { nameFormView } from "../name-form";

const NO_TEAMS_FOR_MANAGER =
  "まだチームがありません。チームを作ると、スキルを足してメンバーを割り当てられます";
const NO_TEAMS_FOR_MEMBER =
  "まだどのチームにも割り当てられていません。管理者に割り当てを頼んでください";

const TeamsPageProps = Schema.Struct({
  canManage: Me.fields.canManage,
  teams: Cache.schemaOf(TeamList),
  creation: Mutation.Model,
  teamHref: Schema.declare(
    (value): value is (teamId: string) => string => typeof value === "function",
  ),
});
type TeamsPageProps = typeof TeamsPageProps.Type;

export const TeamsPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
  HoveredTeamLink: { teamId: Schema.String },
});
type TeamsPageEvents = typeof TeamsPageEvents.Type;

const createTeamFormView = (
  h: Html.H<TeamsPageEvents>,
  creation: Mutation.Model,
) =>
  h.div.class("border-b p-6").children(
    nameFormView(h, {
      id: "create-team-name",
      label: "チーム名",
      submitLabel: "チームを作る",
      saved: null,
      submission: creation,
      isBlocked: false,
      onSubmit: (name) =>
        TeamsPageEvents.Submitted({ sent: Mutation.Sent.CreateTeam({ name }) }),
    }),
  );

const teamListView = (
  h: Html.H<TeamsPageEvents>,
  teams: ReadonlyArray<typeof Team.Type>,
  { canManage, teamHref }: TeamsPageProps,
) =>
  Array.match(teams, {
    onEmpty: () =>
      cardMessageView(
        h,
        canManage ? NO_TEAMS_FOR_MANAGER : NO_TEAMS_FOR_MEMBER,
      ),
    onNonEmpty: (listed) =>
      h.ul.class("divide-y").children(
        Array.map(listed, ({ id, name }) =>
          h.li.key(id).children(
            h.a
              .attr("href", teamHref(id))
              .class("block px-6 py-4 text-sm font-medium hover:bg-muted/50")
              .on(
                "pointerenter",
                whenHovered(TeamsPageEvents.HoveredTeamLink({ teamId: id })),
              )
              .children(name),
          ),
        ),
      ),
  });

export const TeamsPage = Html.component({
  name: "TeamsPage",
  props: TeamsPageProps,
  model: Schema.Null,
  message: TeamsPageEvents,
  events: TeamsPageEvents,
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    h.div.class("space-y-6").children(
      h.div
        .class("space-y-1")
        .children(
          h.h1.class("text-2xl font-semibold").children("チーム"),
          h.p
            .class("text-sm text-muted-foreground")
            .children("チームを開くと、星取表を見て自分のレベルを記入できます"),
        ),
      cardView(
        h,
        ...Cache.match(h.props.teams, {
          onEmpty: () => [cardLoadingView(h)],
          onFailure: (failureMessage) => [cardMessageView(h, failureMessage)],
          onData: ({ teams }) => [
            h.props.canManage && createTeamFormView(h, h.props.creation),
            teamListView(h, teams, h.props),
          ],
        }),
      ),
    ),
});
