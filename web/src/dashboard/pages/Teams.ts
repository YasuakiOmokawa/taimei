import { Array, Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Me, type Team, TeamList } from "../../../../src/spa-contract";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { inputView } from "../../shared/ui/input-view";
import { whenHovered } from "../../shared/when-hovered";
import * as AsyncData from "../async-data";
import * as Cache from "../cache-slot";
import * as Mutation from "../mutation";
import { submitFormView } from "../submit-form-view";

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

const TeamsPageMessage = UiSchema.TaggedEnum({
  UpdatedTeamName: { value: Schema.String },
  SubmittedCreateTeamForm: {},
  HoveredTeamLink: { teamId: Schema.String },
});
type TeamsPageMessage = typeof TeamsPageMessage.Type;

export const TeamsPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
  HoveredTeamLink: { teamId: Schema.String },
});

const createTeamFormView = (
  h: Html.H<TeamsPageMessage>,
  nameDraft: string,
  creation: Mutation.Model,
) =>
  h.div.class("border-b p-6").children(
    submitFormView(h, {
      control: inputView(h, {
        id: "create-team-name",
        label: "チーム名",
        value: nameDraft,
        onInput: (value) => TeamsPageMessage.UpdatedTeamName({ value }),
      }),
      submitLabel: "チームを作る",
      submission: creation,
      isBlocked: false,
      onSubmit: TeamsPageMessage.SubmittedCreateTeamForm(),
    }),
  );

const teamListView = (
  h: Html.H<TeamsPageMessage>,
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
                whenHovered(TeamsPageMessage.HoveredTeamLink({ teamId: id })),
              )
              .children(name),
          ),
        ),
      ),
  });

export const TeamsPage = Html.component({
  name: "TeamsPage",
  props: TeamsPageProps,
  model: Schema.Struct({ nameDraft: Schema.String }),
  message: TeamsPageMessage,
  events: TeamsPageEvents,
}).make({
  init: ($) => ({
    nameDraft: Option.getOrElse(
      Mutation.sentNameOf($.props.creation),
      () => "",
    ),
  }),
  update: {
    UpdatedTeamName: ($, { value }) => $.evolve({ nameDraft: value }),
    SubmittedCreateTeamForm: ($) =>
      $.emit(
        TeamsPageEvents.Submitted({
          sent: Mutation.Sent.CreateTeam({ name: $.model.nameDraft }),
        }),
      ),
    HoveredTeamLink: ($, { teamId }) =>
      $.emit(TeamsPageEvents.HoveredTeamLink({ teamId })),
  },
  view: (h, { nameDraft }) =>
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
        ...AsyncData.matchData(h.props.teams.data, {
          onEmpty: () => [cardLoadingView(h)],
          onFailure: (failureMessage) => [cardMessageView(h, failureMessage)],
          onData: ({ teams }) => [
            h.props.canManage &&
              createTeamFormView(h, nameDraft, h.props.creation),
            teamListView(h, teams, h.props),
          ],
        }),
      ),
    ),
});
