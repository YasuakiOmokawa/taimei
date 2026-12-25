import { Option, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronLeft } from "lucide";
import { Me, TeamPage as Team } from "../../../../src/spa-contract";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import { iconView } from "../../shared/ui/icon-view";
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
  type Roster,
  type TeamDetail,
  teamSkillMatrix,
  withMyLevels,
} from "../skill-matrix";
import { skillMatrixSectionView } from "../skill-matrix-view";

const TeamPageProps = Schema.Struct({
  teamId: Schema.String,
  myUserId: Me.fields.userId,
  team: Cache.schemaOf(Team),
  mutations: Schema.Struct({ SaveMyLevels: Mutation.Model }),
  teamsHref: Schema.String,
});
type TeamPageProps = typeof TeamPageProps.Type;

const TeamPageMessage = UiSchema.TaggedEnum({
  EditedMyLevel: { skillId: Schema.String, edited: LevelDraft },
  SubmittedMyLevels: {},
});
type TeamPageMessage = typeof TeamPageMessage.Type;

export const TeamPageEvents = UiSchema.TaggedEnum({
  Submitted: { sent: Mutation.Sent },
});

const TeamPageModel = Schema.Struct({ myLevelsDraft: MyLevelsDraft });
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

type NamedItem = Readonly<{ key: string; name: string }>;

const namedItemsOrMessageView = (
  h: Html.H<TeamPageMessage>,
  items: ReadonlyArray<NamedItem>,
  emptyMessage: string,
) =>
  items.length > 0
    ? h.ul
        .class("divide-y border-t")
        .children(
          items.map(({ key, name }) =>
            h.li
              .key(key)
              .class(
                "flex min-h-12 items-center justify-between gap-4 px-6 py-3 text-sm",
              )
              .children(h.span.class("min-w-0 break-words").children(name)),
          ),
        )
    : cardMessageView(h, emptyMessage);

const skillsSectionView = (
  h: Html.H<TeamPageMessage>,
  skills: TeamDetail["skills"],
) =>
  sectionView(
    h,
    { title: "スキル", description: "星取表の列になります" },
    namedItemsOrMessageView(
      h,
      skills.map(({ id, name }) => ({ key: id, name })),
      "スキルがありません",
    ),
  );

const assignmentsSectionView = (h: Html.H<TeamPageMessage>, roster: Roster) =>
  sectionView(
    h,
    { title: "割り当てたメンバー", description: "星取表の行になります" },
    namedItemsOrMessageView(
      h,
      roster.assigned.map(({ userId, name }) => ({ key: userId, name })),
      "割り当てたメンバーがいません",
    ),
  );

const loadedTeamView = (
  h: Html.H<TeamPageMessage>,
  { team, myCells, roster }: LoadedTeam,
  model: TeamPageModel,
  props: TeamPageProps,
) =>
  teamFrameView(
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
        skillsSectionView(h, team.skills),
        assignmentsSectionView(h, roster),
      ),
  );

export const TeamPage = Html.component({
  name: "TeamPage",
  props: TeamPageProps,
  model: TeamPageModel,
  message: TeamPageMessage,
  events: TeamPageEvents,
}).make({
  init: ($) => ({ myLevelsDraft: myLevelsDraftBeingSent($.props) }),
  update: {
    EditedMyLevel: ($, { skillId, edited }) =>
      $.evolve({
        myLevelsDraft: (draft) => draftedWith(draft, skillId, edited),
      }),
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
        loadedTeamView(h, loadedTeamFrom(loaded, props), model, props),
    });
  },
});
