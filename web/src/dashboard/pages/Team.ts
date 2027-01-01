import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronLeft } from "lucide";
import { Me, TeamPage as Team } from "../../../../src/spa-contract";
import { rejectionAlertView } from "../../shared/ui/alert-text-view";
import { submittingButtonView } from "../../shared/ui/button-view";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { iconView } from "../../shared/ui/icon-view";
import { assignFormView } from "../assign-form";
import * as Cache from "../cache-slot";
import * as Mutation from "../mutation";
import { Mutations, mutationAt, type TeamMutation } from "../mutations";
import { myLevelsFormView, teamShownWhileSaving } from "../my-levels-form";
import { nameFormView } from "../name-form";
import { sectionFooterView, sectionView } from "../section-view";
import { type Roster, rosterOf, type TeamDetail } from "../skill-matrix";
import { skillMatrixSectionView } from "../skill-matrix-view";

const TeamPageProps = Schema.Struct({
  teamId: Schema.String,
  myUserId: Me.fields.userId,
  canManage: Me.fields.canManage,
  team: Cache.schemaOf(Team),
  mutations: Mutations,
  teamsHref: Schema.String,
});
type TeamPageProps = typeof TeamPageProps.Type;

export const TeamPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
});
type TeamPageEvents = typeof TeamPageEvents.Type;

const submitted = (sent: Mutation.Sent) => TeamPageEvents.Submitted({ sent });

const mutationOf = ({ mutations, teamId }: TeamPageProps, _tag: TeamMutation) =>
  mutationAt(mutations, { _tag, teamId });

const teamFrameView = (
  h: Html.H<TeamPageEvents>,
  teamsHref: string,
  title: string | undefined,
  ...children: ReadonlyArray<View.Input<TeamPageEvents>>
) =>
  h.div.class("space-y-6").children(
    h.div.class("space-y-2").children(
      h.a
        .attr("href", teamsHref)
        .class(
          "inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground",
        )
        .children(iconView(h, ChevronLeft, "size-4"), "チーム"),
      title !== undefined &&
        h.h1.class("text-2xl font-semibold").children(title),
    ),
    ...children,
  );

type Shown = Readonly<{
  h: Html.H<TeamPageEvents>;
  props: TeamPageProps;
  isBlocked: boolean;
}>;

type NamedItem = Readonly<{
  key: string;
  name: string;
  removal: View.Input<TeamPageEvents>;
}>;

const namedItemsView = ({ h }: Shown, items: ReadonlyArray<NamedItem>) =>
  h.ul
    .class("divide-y border-t")
    .children(
      items.map(({ key, name, removal }) =>
        h.li
          .key(key)
          .class(
            "flex min-h-12 items-center justify-between gap-4 px-6 py-3 text-sm",
          )
          .children(
            h.span.class("min-w-0 break-words").children(name),
            removal,
          ),
      ),
    );

const namedItemsOrMessageView = (
  shown: Shown,
  items: ReadonlyArray<NamedItem>,
  emptyMessage: string,
) =>
  items.length > 0
    ? namedItemsView(shown, items)
    : cardMessageView(shown.h, emptyMessage);

const removalButtonView = (
  { h, props, isBlocked }: Shown,
  config: Readonly<{ label: string; accessibleName?: string }>,
  sent: Mutation.ConfirmedSent,
) =>
  submittingButtonView(h, {
    ...config,
    look: "destructiveOutlineSmall",
    type: "button",
    submission: mutationOf(props, sent._tag),
    isBlocked,
    onClick: submitted(sent),
  });

const addSkillFooterView = ({ h, props, isBlocked }: Shown) =>
  sectionFooterView(
    h,
    rejectionAlertView(h, mutationOf(props, "RemoveSkill")),
    nameFormView(h, {
      id: "add-skill-name",
      label: "スキル名",
      submitLabel: "スキルを足す",
      saved: null,
      submission: mutationOf(props, "AddSkill"),
      isBlocked,
      onSubmit: (name) =>
        submitted(Mutation.Sent.AddSkill({ teamId: props.teamId, name })),
    }),
  );

const skillsSectionView = (shown: Shown, skills: TeamDetail["skills"]) => {
  const { h, props } = shown;
  return sectionView(
    h,
    { title: "スキル", description: "星取表の列になります" },
    namedItemsOrMessageView(
      shown,
      skills.map(({ id, name }) => ({
        key: id,
        name,
        removal:
          props.canManage &&
          removalButtonView(
            shown,
            { label: "削除", accessibleName: `${name} を削除` },
            Mutation.Sent.RemoveSkill({
              teamId: props.teamId,
              skillId: id,
              confirmation: `スキル「${name}」を削除します。このスキルに記入したレベルも消え、元に戻せません。`,
            }),
          ),
      })),
      "スキルがありません",
    ),
    props.canManage && addSkillFooterView(shown),
  );
};

const assignedItemOf = (
  shown: Shown,
  userId: string,
  name: string,
): NamedItem => ({
  key: userId,
  name,
  removal:
    shown.props.canManage &&
    removalButtonView(
      shown,
      { label: "外す", accessibleName: `${name} を外す` },
      Mutation.Sent.UnassignMember({
        teamId: shown.props.teamId,
        userId,
        confirmation: `${name} をこのチームから外します。このチームに記入したレベルも消え、元に戻せません。`,
      }),
    ),
});

const departedAssignmentsView = (
  shown: Shown,
  departedUserIds: ReadonlyArray<string>,
) => [
  shown.h.h3
    .class("border-t px-6 pt-4 pb-2 text-sm font-medium")
    .children("事業所にいない人の割り当て"),
  namedItemsView(
    shown,
    departedUserIds.map((userId) => assignedItemOf(shown, userId, userId)),
  ),
];

const assignmentsSectionView = (shown: Shown, roster: Roster) => {
  const { h, props, isBlocked } = shown;
  return sectionView(
    h,
    { title: "割り当てたメンバー", description: "星取表の行になります" },
    namedItemsOrMessageView(
      shown,
      roster.assigned.map(({ userId, name }) =>
        assignedItemOf(shown, userId, name),
      ),
      "割り当てたメンバーがいません",
    ),
    props.canManage &&
      roster.departedUserIds.length > 0 &&
      departedAssignmentsView(shown, roster.departedUserIds),
    props.canManage &&
      assignFormView(h, {
        candidates: roster.candidates,
        submission: mutationOf(props, "AssignMember"),
        unassignment: mutationOf(props, "UnassignMember"),
        isBlocked,
        onSubmit: (userId) =>
          submitted(
            Mutation.Sent.AssignMember({ teamId: props.teamId, userId }),
          ),
      }),
  );
};

const teamDeletionView = (shown: Shown, teamName: string) => {
  const { h, props } = shown;
  return h.div
    .class(
      "flex flex-wrap items-center justify-between gap-4 border-t px-6 py-4",
    )
    .children(
      h.p
        .class("text-sm text-muted-foreground")
        .children(
          "チームを削除すると、スキル・割り当て・記入したレベルも消えます",
        ),
      h.div.class("flex flex-wrap items-center gap-x-4 gap-y-2").children(
        rejectionAlertView(h, mutationOf(props, "DeleteTeam")),
        removalButtonView(
          shown,
          { label: "チームを削除" },
          Mutation.Sent.DeleteTeam({
            teamId: props.teamId,
            confirmation: `「${teamName}」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。`,
          }),
        ),
      ),
    );
};

const teamNameSectionView = (shown: Shown, team: TeamDetail) => {
  const { h, props, isBlocked } = shown;
  return sectionView(
    h,
    { title: "チーム名" },
    h.div.class("px-6 pb-6").children(
      nameFormView(h, {
        id: "rename-team-name",
        label: "チーム名",
        submitLabel: "名前を変える",
        saved: team.name,
        submission: mutationOf(props, "RenameTeam"),
        isBlocked,
        onSubmit: (name) =>
          submitted(Mutation.Sent.RenameTeam({ teamId: props.teamId, name })),
      }),
    ),
    teamDeletionView(shown, team.name),
  );
};

const loadedTeamView = (shown: Shown, { team, members }: Team) => {
  const { h, props } = shown;
  const { teamId, myUserId } = props;
  const saving = mutationOf(props, "SaveMyLevels");
  const roster = rosterOf(
    teamShownWhileSaving(team, myUserId, saving),
    members,
  );
  return teamFrameView(
    h,
    props.teamsHref,
    team.name,
    skillMatrixSectionView(h, roster),
    myLevelsFormView(h, {
      saved: team,
      myUserId,
      submission: saving,
      onSubmit: (entries) =>
        submitted(Mutation.Sent.SaveMyLevels({ teamId, myUserId, entries })),
    }),
    h.div
      .key("skills-and-assignments")
      .class("grid items-start gap-6 lg:grid-cols-2")
      .children(
        skillsSectionView(shown, team.skills),
        assignmentsSectionView(shown, roster),
      ),
    props.canManage && teamNameSectionView(shown, team),
  );
};

export const TeamPage = Html.component({
  name: "TeamPage",
  props: TeamPageProps,
  model: Schema.Null,
  message: TeamPageEvents,
  events: TeamPageEvents,
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) => {
    const { props } = h;
    const untitled = (content: View.Input<TeamPageEvents>) =>
      teamFrameView(h, props.teamsHref, undefined, cardView(h, content));
    return Cache.match(props.team, {
      onEmpty: () => untitled(cardLoadingView(h)),
      onFailure: (failureMessage) =>
        untitled(cardMessageView(h, failureMessage)),
      onData: (loaded) =>
        loadedTeamView(
          { h, props, isBlocked: Cache.isPending(props.team) },
          loaded,
        ),
    });
  },
});
