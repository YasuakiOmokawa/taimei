import { Option, Schema, Struct } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronLeft } from "lucide";
import { Me, TeamPage as Team } from "../../../../src/spa-contract";
import { rejectionAlertView } from "../../shared/ui/alert-text-view";
import { buttonView } from "../../shared/ui/button-view";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { iconView } from "../../shared/ui/icon-view";
import { inputView } from "../../shared/ui/input-view";
import { selectView } from "../../shared/ui/select-view";
import * as AsyncData from "../async-data";
import * as Cache from "../cache-slot";
import * as Mutation from "../mutation";
import {
  draftedWith,
  draftOfSentLevels,
  LevelDraft,
  MyLevelsDraft,
  myLevelsFormView,
  shownEntriesOf,
} from "../my-levels-form";
import { sectionView } from "../section-view";
import {
  type Cell,
  type Member,
  type Roster,
  type TeamDetail,
  teamSkillMatrix,
  withMyLevels,
} from "../skill-matrix";
import { skillMatrixSectionView } from "../skill-matrix-view";
import { submitFormView } from "../submit-form-view";

const TeamMutations = Schema.Struct({
  SaveMyLevels: Mutation.Model,
  RenameTeam: Mutation.Model,
  AddSkill: Mutation.Model,
  AssignMember: Mutation.Model,
  RemoveSkill: Mutation.Model,
  UnassignMember: Mutation.Model,
  DeleteTeam: Mutation.Model,
} satisfies Record<Exclude<Mutation.Sent["_tag"], "CreateTeam">, Schema.Top>);

const TeamPageProps = Schema.Struct({
  teamId: Schema.String,
  myUserId: Me.fields.userId,
  canManage: Me.fields.canManage,
  team: Cache.schemaOf(Team),
  mutations: TeamMutations,
  teamsHref: Schema.String,
});
type TeamPageProps = typeof TeamPageProps.Type;

const RenameDraft = Schema.Struct({
  value: Schema.String,
  editedFrom: Schema.String,
});

const DRAFT_BY_ADDITION = {
  AddSkill: { skillNameDraft: "" },
  AssignMember: { assigneeDraft: null },
} as const;

const Addition = Schema.Literals(Struct.keys(DRAFT_BY_ADDITION));

const TeamPageMessage = UiSchema.TaggedEnum({
  EditedMyLevel: { skillId: Schema.String, edited: LevelDraft },
  EditedTeamName: RenameDraft.fields,
  EditedSkillName: { value: Schema.String },
  SelectedAssignee: { userId: Schema.String },
  SubmittedMyLevels: {},
  SubmittedRename: {},
  SubmittedAddSkill: {},
  SubmittedAssign: {},
  ClickedRemoval: { sent: Mutation.Sent },
  SucceededAdditions: { additions: Schema.Array(Addition) },
});
type TeamPageMessage = typeof TeamPageMessage.Type;

export const TeamPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
});

const TeamPageModel = Schema.Struct({
  myLevelsDraft: MyLevelsDraft,
  renameDraft: Schema.NullOr(RenameDraft),
  skillNameDraft: Schema.String,
  assigneeDraft: Schema.NullOr(Schema.String),
});
type TeamPageModel = typeof TeamPageModel.Type;

const teamFrameView = (
  h: Html.H<TeamPageMessage>,
  teamsHref: string,
  title: string | undefined,
  ...children: ReadonlyArray<View.Input<TeamPageMessage>>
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

type LoadedTeam = Readonly<{
  team: TeamDetail;
  myCells: ReadonlyArray<Cell>;
  roster: Roster;
}>;

const loadedTeamFrom = (
  { team: saved, members }: Team,
  { myUserId, mutations: { SaveMyLevels } }: TeamPageProps,
): LoadedTeam => {
  const team = Option.match(Mutation.sentLevelsOf(SaveMyLevels), {
    onNone: () => saved,
    onSome: (entries) => withMyLevels(saved, myUserId, entries),
  });
  return { team, ...teamSkillMatrix(team, members, myUserId) };
};

const myLevelsDraftBeingSent = ({
  team: { data },
  myUserId,
  mutations: { SaveMyLevels },
}: TeamPageProps): MyLevelsDraft =>
  Option.match(
    Option.all({
      entries: Mutation.sentLevelsOf(SaveMyLevels),
      saved: AsyncData.getData(data),
    }),
    {
      onNone: () => ({}),
      onSome: ({ entries, saved }) =>
        draftOfSentLevels(
          entries,
          teamSkillMatrix(saved.team, saved.members, myUserId).myCells,
        ),
    },
  );

const loadedTeamOf = (props: TeamPageProps) =>
  Option.map(AsyncData.getData(props.team.data), (loaded) =>
    loadedTeamFrom(loaded, props),
  );

const shownTeamNameOf = (
  { renameDraft }: TeamPageModel,
  { name }: TeamDetail,
) => (renameDraft?.editedFrom === name ? renameDraft.value : name);

const assigneeOf = ({ assigneeDraft }: TeamPageModel, { candidates }: Roster) =>
  candidates.find(({ userId }) => userId === assigneeDraft) ?? candidates[0];

type Shown = Readonly<{
  h: Html.H<TeamPageMessage>;
  model: TeamPageModel;
  props: TeamPageProps;
  isBlocked: boolean;
}>;

type NamedItem = Readonly<{
  key: string;
  name: string;
  removal: View.Input<TeamPageMessage>;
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
  { h, props: { mutations }, isBlocked }: Shown,
  config: Readonly<{ label: string; accessibleName?: string }>,
  sent: Extract<
    Mutation.Sent,
    { _tag: "RemoveSkill" | "UnassignMember" | "DeleteTeam" }
  >,
) =>
  buttonView(h, {
    ...config,
    look: "destructiveOutlineSmall",
    type: "button",
    submission: mutations[sent._tag],
    isBlocked,
    onClick: TeamPageMessage.ClickedRemoval({ sent }),
  });

const managementFooterView = (
  { h }: Shown,
  ...children: ReadonlyArray<View.Input<TeamPageMessage>>
) => h.div.class("space-y-2 border-t px-6 py-4").children(...children);

const addSkillFooterView = (shown: Shown) => {
  const { h, model, props, isBlocked } = shown;
  return managementFooterView(
    shown,
    rejectionAlertView(h, props.mutations.RemoveSkill),
    submitFormView(h, {
      control: inputView(h, {
        id: "add-skill-name",
        label: "スキル名",
        value: model.skillNameDraft,
        onInput: (value) => TeamPageMessage.EditedSkillName({ value }),
      }),
      submitLabel: "スキルを足す",
      submission: props.mutations.AddSkill,
      isBlocked,
      onSubmit: TeamPageMessage.SubmittedAddSkill(),
    }),
  );
};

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

const assignFormView = (
  { h, props, isBlocked }: Shown,
  roster: Roster,
  assignee: Member,
) =>
  submitFormView(h, {
    control: selectView(h, {
      id: "assignee",
      label: "割り当てるメンバー",
      value: assignee.userId,
      options: roster.candidates.map(({ userId, name }) => ({
        value: userId,
        label: name,
      })),
      onChange: (userId) => TeamPageMessage.SelectedAssignee({ userId }),
      look: "field",
    }),
    submitLabel: "割り当てる",
    submission: props.mutations.AssignMember,
    isBlocked,
    onSubmit: TeamPageMessage.SubmittedAssign(),
  });

const assignmentFooterView = (shown: Shown, roster: Roster) => {
  const { h, model, props } = shown;
  const rejection = rejectionAlertView(h, props.mutations.UnassignMember);
  const assignee = assigneeOf(model, roster);
  const form =
    assignee !== undefined && assignFormView(shown, roster, assignee);
  return (
    (rejection !== undefined || form !== false) &&
    managementFooterView(shown, rejection, form)
  );
};

const assignmentsSectionView = (shown: Shown, roster: Roster) => {
  const { h, props } = shown;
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
    props.canManage && assignmentFooterView(shown, roster),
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
        rejectionAlertView(h, props.mutations.DeleteTeam),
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
  const { h, model, props, isBlocked } = shown;
  return sectionView(
    h,
    { title: "チーム名" },
    h.div.class("px-6 pb-6").children(
      submitFormView(h, {
        control: inputView(h, {
          id: "rename-team-name",
          label: "チーム名",
          value: shownTeamNameOf(model, team),
          onInput: (value) =>
            TeamPageMessage.EditedTeamName({ value, editedFrom: team.name }),
        }),
        submitLabel: "名前を変える",
        submission: props.mutations.RenameTeam,
        isBlocked,
        onSubmit: TeamPageMessage.SubmittedRename(),
      }),
    ),
    teamDeletionView(shown, team.name),
  );
};

const loadedTeamView = (
  shown: Shown,
  { team, myCells, roster }: LoadedTeam,
) => {
  const { h, model, props } = shown;
  return teamFrameView(
    h,
    props.teamsHref,
    team.name,
    skillMatrixSectionView(h, roster),
    myCells.length > 0 &&
      myLevelsFormView(h, {
        cells: myCells,
        draft: model.myLevelsDraft,
        saving: props.mutations.SaveMyLevels,
        onEdit: (skillId, edited) =>
          TeamPageMessage.EditedMyLevel({ skillId, edited }),
        onSubmit: TeamPageMessage.SubmittedMyLevels(),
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

const additionsSucceededBetween = (
  previous: TeamPageProps,
  { mutations }: TeamPageProps,
) =>
  Struct.keys(DRAFT_BY_ADDITION).filter(
    (addition) =>
      Mutation.Model.is("Submitting")(previous.mutations[addition]) &&
      Mutation.Model.is("Idle")(mutations[addition]),
  );

export const TeamPage = Html.component({
  name: "TeamPage",
  props: TeamPageProps,
  model: TeamPageModel,
  message: TeamPageMessage,
  events: TeamPageEvents,
}).make({
  init: ($) => {
    const { AddSkill, RenameTeam, AssignMember } = $.props.mutations;
    return {
      myLevelsDraft: myLevelsDraftBeingSent($.props),
      renameDraft: Option.getOrNull(
        Option.all({
          value: Mutation.sentNameOf(RenameTeam),
          editedFrom: Option.map(
            AsyncData.getData($.props.team.data),
            ({ team }) => team.name,
          ),
        }),
      ),
      skillNameDraft: Option.getOrElse(Mutation.sentNameOf(AddSkill), () => ""),
      assigneeDraft: Option.getOrNull(Mutation.sentUserIdOf(AssignMember)),
    };
  },
  onPropsChange: (props, previous) => {
    const additions = additionsSucceededBetween(previous, props);
    return additions.length > 0
      ? TeamPageMessage.SucceededAdditions({ additions })
      : undefined;
  },
  update: {
    EditedMyLevel: ($, { skillId, edited }) =>
      $.evolve({
        myLevelsDraft: (draft) => draftedWith(draft, skillId, edited),
      }),
    EditedTeamName: ($, { value, editedFrom }) =>
      $.evolve({ renameDraft: { value, editedFrom } }),
    EditedSkillName: ($, { value }) => $.evolve({ skillNameDraft: value }),
    SelectedAssignee: ($, { userId }) => $.evolve({ assigneeDraft: userId }),
    SubmittedMyLevels: ($) =>
      Option.match(loadedTeamOf($.props), {
        onNone: () => $,
        onSome: ({ myCells }) =>
          $.emit(
            TeamPageEvents.Submitted({
              sent: Mutation.Sent.SaveMyLevels({
                teamId: $.props.teamId,
                myUserId: $.props.myUserId,
                entries: shownEntriesOf($.model.myLevelsDraft, myCells),
              }),
            }),
          ),
      }),
    SubmittedRename: ($) =>
      Option.match(loadedTeamOf($.props), {
        onNone: () => $,
        onSome: ({ team }) =>
          $.emit(
            TeamPageEvents.Submitted({
              sent: Mutation.Sent.RenameTeam({
                teamId: $.props.teamId,
                name: shownTeamNameOf($.model, team),
              }),
            }),
          ),
      }),
    SubmittedAddSkill: ($) =>
      $.emit(
        TeamPageEvents.Submitted({
          sent: Mutation.Sent.AddSkill({
            teamId: $.props.teamId,
            name: $.model.skillNameDraft,
          }),
        }),
      ),
    SubmittedAssign: ($) =>
      Option.match(
        Option.flatMapNullishOr(loadedTeamOf($.props), ({ roster }) =>
          assigneeOf($.model, roster),
        ),
        {
          onNone: () => $,
          onSome: ({ userId }) =>
            $.emit(
              TeamPageEvents.Submitted({
                sent: Mutation.Sent.AssignMember({
                  teamId: $.props.teamId,
                  userId,
                }),
              }),
            ),
        },
      ),
    ClickedRemoval: ($, { sent }) => $.emit(TeamPageEvents.Submitted({ sent })),
    SucceededAdditions: ($, { additions }) =>
      $.set(
        additions.reduce(
          (model, addition) => ({ ...model, ...DRAFT_BY_ADDITION[addition] }),
          $.model,
        ),
      ),
  },
  view: (h, model) => {
    const { props } = h;
    const untitled = (content: View.Input<TeamPageMessage>) =>
      teamFrameView(h, props.teamsHref, undefined, cardView(h, content));
    return AsyncData.matchData(props.team.data, {
      onEmpty: () => untitled(cardLoadingView(h)),
      onFailure: (failureMessage) =>
        untitled(cardMessageView(h, failureMessage)),
      onData: (loaded) =>
        loadedTeamView(
          { h, model, props, isBlocked: AsyncData.isPending(props.team.data) },
          loadedTeamFrom(loaded, props),
        ),
    });
  },
});
