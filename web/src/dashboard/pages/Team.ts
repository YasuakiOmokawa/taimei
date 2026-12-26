import { Option, Schema, Struct } from "effect";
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
import { inputView } from "../../shared/ui/input-view";
import { selectView } from "../../shared/ui/select-view";
import * as Cache from "../cache-slot";
import * as Mutation from "../mutation";
import { Mutations, mutationAt, type TeamMutation } from "../mutations";
import {
  draftedWith,
  draftLeftAfterSaving,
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

const TeamPageProps = Schema.Struct({
  teamId: Schema.String,
  myUserId: Me.fields.userId,
  canManage: Me.fields.canManage,
  team: Cache.schemaOf(Team),
  mutations: Mutations,
  teamsHref: Schema.String,
});
type TeamPageProps = typeof TeamPageProps.Type;

const mutationOf = ({ mutations, teamId }: TeamPageProps, _tag: TeamMutation) =>
  mutationAt(mutations, { _tag, teamId });

const SENT_FROM_FORM = {
  SaveMyLevels: ({ teamId, myUserId }, { myLevelsDraft }, { myCells }) =>
    Mutation.Sent.SaveMyLevels({
      teamId,
      myUserId,
      entries: shownEntriesOf(myLevelsDraft, myCells),
    }),
  RenameTeam: ({ teamId }, model, { team }) =>
    Mutation.Sent.RenameTeam({ teamId, name: shownTeamNameOf(model, team) }),
  AddSkill: ({ teamId }, { skillNameDraft }) =>
    Mutation.Sent.AddSkill({ teamId, name: skillNameDraft }),
  AssignMember: ({ teamId }, model, { roster }) => {
    const assignee = assigneeOf(model, roster);
    return (
      assignee &&
      Mutation.Sent.AssignMember({ teamId, userId: assignee.userId })
    );
  },
} satisfies {
  readonly [Form in TeamMutation]?: (
    props: TeamPageProps,
    model: TeamPageModel,
    loaded: LoadedTeam,
  ) => Extract<Mutation.Sent, { _tag: Form }> | undefined;
};

const Form = Schema.Literals(Struct.keys(SENT_FROM_FORM));
type Form = typeof Form.Type;

const DRAFT_ONCE_SAVED = {
  SaveMyLevels: ({ myLevelsDraft }, props) => ({
    myLevelsDraft: draftLeftAfterSaving(myLevelsDraft, savedCellsOf(props)),
  }),
  RenameTeam: () => ({ renameDraft: null }),
  AddSkill: ({ skillNameDraft }, _, sent) =>
    Option.contains(Mutation.sentNameOf(sent), skillNameDraft)
      ? { skillNameDraft: "" }
      : {},
  AssignMember: ({ assigneeDraft }, _, sent) =>
    Option.contains(Mutation.sentUserIdOf(sent), assigneeDraft)
      ? { assigneeDraft: null }
      : {},
} satisfies Readonly<
  Record<
    Form,
    (
      model: TeamPageModel,
      props: TeamPageProps,
      sent: Mutation.Model,
    ) => Partial<TeamPageModel>
  >
>;

const TeamPageMessage = UiSchema.TaggedEnum({
  EditedMyLevel: { skillId: Schema.String, edited: LevelDraft },
  EditedTeamName: { value: Schema.String },
  EditedSkillName: { value: Schema.String },
  SelectedAssignee: { userId: Schema.String },
  SubmittedForm: { form: Form },
  ClickedRemoval: { sent: Mutation.Sent },
  SavedForms: {
    forms: Schema.Array(Schema.Struct({ form: Form, sent: Mutation.Model })),
  },
});
type TeamPageMessage = typeof TeamPageMessage.Type;

export const TeamPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
});

const TeamPageModel = Schema.Struct({
  myLevelsDraft: MyLevelsDraft,
  renameDraft: Schema.NullOr(Schema.String),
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
  props: TeamPageProps,
): LoadedTeam => {
  const team = Option.match(
    Mutation.sentLevelsOf(mutationOf(props, "SaveMyLevels")),
    {
      onNone: () => saved,
      onSome: (entries) => withMyLevels(saved, props.myUserId, entries),
    },
  );
  return { team, ...teamSkillMatrix(team, members, props.myUserId) };
};

const savedCellsOf = ({ team, myUserId }: TeamPageProps) =>
  Option.match(Cache.valueOf(team), {
    onNone: () => [],
    onSome: ({ team: saved, members }) =>
      teamSkillMatrix(saved, members, myUserId).myCells,
  });

const myLevelsDraftBeingSent = (props: TeamPageProps): MyLevelsDraft =>
  Option.match(Mutation.sentLevelsOf(mutationOf(props, "SaveMyLevels")), {
    onNone: () => ({}),
    onSome: (entries) => draftOfSentLevels(entries, savedCellsOf(props)),
  });

const shownTeamNameOf = (
  { renameDraft }: TeamPageModel,
  { name }: TeamDetail,
) => renameDraft ?? name;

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
  { h, props, isBlocked }: Shown,
  config: Readonly<{ label: string; accessibleName?: string }>,
  sent: Extract<
    Mutation.Sent,
    { _tag: "RemoveSkill" | "UnassignMember" | "DeleteTeam" }
  >,
) =>
  submittingButtonView(h, {
    ...config,
    look: "destructiveOutlineSmall",
    type: "button",
    submission: mutationOf(props, sent._tag),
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
    rejectionAlertView(h, mutationOf(props, "RemoveSkill")),
    submitFormView(h, {
      control: inputView(h, {
        id: "add-skill-name",
        label: "スキル名",
        value: model.skillNameDraft,
        onInput: (value) => TeamPageMessage.EditedSkillName({ value }),
      }),
      submitLabel: "スキルを足す",
      submission: mutationOf(props, "AddSkill"),
      isBlocked,
      onSubmit: TeamPageMessage.SubmittedForm({ form: "AddSkill" }),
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
    submission: mutationOf(props, "AssignMember"),
    isBlocked,
    onSubmit: TeamPageMessage.SubmittedForm({ form: "AssignMember" }),
  });

const assignmentFooterView = (shown: Shown, roster: Roster) => {
  const { h, model, props } = shown;
  const rejection = rejectionAlertView(h, mutationOf(props, "UnassignMember"));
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
          onInput: (value) => TeamPageMessage.EditedTeamName({ value }),
        }),
        submitLabel: "名前を変える",
        submission: mutationOf(props, "RenameTeam"),
        isBlocked,
        onSubmit: TeamPageMessage.SubmittedForm({ form: "RenameTeam" }),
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
        saving: mutationOf(props, "SaveMyLevels"),
        onEdit: (skillId, edited) =>
          TeamPageMessage.EditedMyLevel({ skillId, edited }),
        onSubmit: TeamPageMessage.SubmittedForm({ form: "SaveMyLevels" }),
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

const savedNameOf = ({ team }: TeamPageProps) =>
  Option.getOrUndefined(Cache.valueOf(team))?.team.name;

const formsSavedBetween = (previous: TeamPageProps, props: TeamPageProps) =>
  Form.literals.filter((form) =>
    form === "RenameTeam"
      ? savedNameOf(previous) !== savedNameOf(props)
      : Mutation.Model.is("Submitting")(mutationOf(previous, form)) &&
        Mutation.Model.is("Idle")(mutationOf(props, form)),
  );

export const TeamPage = Html.component({
  name: "TeamPage",
  props: TeamPageProps,
  model: TeamPageModel,
  message: TeamPageMessage,
  events: TeamPageEvents,
}).make({
  init: ({ props }) => {
    const sentName = (_tag: "AddSkill" | "RenameTeam") =>
      Mutation.sentNameOf(mutationOf(props, _tag));
    return {
      myLevelsDraft: myLevelsDraftBeingSent(props),
      renameDraft: Option.getOrNull(sentName("RenameTeam")),
      skillNameDraft: Option.getOrElse(sentName("AddSkill"), () => ""),
      assigneeDraft: Option.getOrNull(
        Mutation.sentUserIdOf(mutationOf(props, "AssignMember")),
      ),
    };
  },
  onPropsChange: (props, previous) => {
    const forms = formsSavedBetween(previous, props);
    return forms.length > 0
      ? TeamPageMessage.SavedForms({
          forms: forms.map((form) => ({
            form,
            sent: mutationOf(previous, form),
          })),
        })
      : undefined;
  },
  update: {
    EditedMyLevel: ($, { skillId, edited }) =>
      $.evolve({
        myLevelsDraft: (draft) => draftedWith(draft, skillId, edited),
      }),
    EditedTeamName: ($, { value }) => $.evolve({ renameDraft: value }),
    EditedSkillName: ($, { value }) => $.evolve({ skillNameDraft: value }),
    SelectedAssignee: ($, { userId }) => $.evolve({ assigneeDraft: userId }),
    SubmittedForm: ($, { form }) =>
      Option.match(
        Option.flatMapNullishOr(Cache.valueOf($.props.team), (saved) =>
          SENT_FROM_FORM[form](
            $.props,
            $.model,
            loadedTeamFrom(saved, $.props),
          ),
        ),
        {
          onNone: () => $,
          onSome: (sent) =>
            $.evolve({
              assigneeDraft: (draft) =>
                sent._tag === "AssignMember" ? sent.userId : draft,
            }).emit(TeamPageEvents.Submitted({ sent })),
        },
      ),
    ClickedRemoval: ($, { sent }) => $.emit(TeamPageEvents.Submitted({ sent })),
    SavedForms: ($, { forms }) =>
      $.set(
        forms.reduce<TeamPageModel>(
          (model, { form, sent }) => ({
            ...model,
            ...DRAFT_ONCE_SAVED[form](model, $.props, sent),
          }),
          $.model,
        ),
      ),
  },
  view: (h, model) => {
    const { props } = h;
    const untitled = (content: View.Input<TeamPageMessage>) =>
      teamFrameView(h, props.teamsHref, undefined, cardView(h, content));
    return Cache.match(props.team, {
      onEmpty: () => untitled(cardLoadingView(h)),
      onFailure: (failureMessage) =>
        untitled(cardMessageView(h, failureMessage)),
      onData: (loaded) =>
        loadedTeamView(
          { h, model, props, isBlocked: Cache.isPending(props.team) },
          loadedTeamFrom(loaded, props),
        ),
    });
  },
});
