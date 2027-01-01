import { Array, Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Level, SkillLevel, TeamPage } from "../../../src/spa-contract";
import { crashView } from "../shared/crash-view";
import { rejectionAlertView } from "../shared/ui/alert-text-view";
import { submittingButtonView } from "../shared/ui/button-view";
import { checkboxView } from "../shared/ui/input-view";
import { selectView } from "../shared/ui/select-view";
import {
  LEVEL_SENT_WHEN_UNCHOSEN,
  levels,
  symbolOrBlank,
  UNRECORDED_MARK,
} from "./level";
import * as Mutation from "./mutation";
import { sectionView } from "./section-view";
import {
  type Cell,
  isRecorded,
  myCellsOf,
  type TeamDetail,
  withMyLevels,
} from "./skill-matrix";

const LevelDraft = Schema.Struct({
  level: Schema.optionalKey(Schema.String),
  wantsToLearn: Schema.optionalKey(Schema.Boolean),
});

const MyLevelsDraft = Schema.Record(Schema.String, LevelDraft);
type MyLevelsDraft = typeof MyLevelsDraft.Type;

const draftedWith = (
  draft: MyLevelsDraft,
  skillId: string,
  edited: typeof LevelDraft.Type,
): MyLevelsDraft => ({ ...draft, [skillId]: { ...draft[skillId], ...edited } });

const UNRECORDED_LEVEL = "";

const LEVEL_OPTIONS = Array.map(
  Object.entries(levels),
  ([level, { symbol, label }]) => ({
    value: level,
    label: `${symbolOrBlank(symbol)}: ${label}`,
  }),
);

const OPTIONS_OF_UNRECORDED = [
  { value: UNRECORDED_LEVEL, label: `${UNRECORDED_MARK}: 未記入` },
  ...LEVEL_OPTIONS,
];

const levelOptionsOf = (cell: Cell) =>
  isRecorded(cell) ? LEVEL_OPTIONS : OPTIONS_OF_UNRECORDED;

const shownLevelOf = (draft: MyLevelsDraft, cell: Cell) => {
  const drafted = draft[cell.skill.id]?.level;
  return drafted !== undefined &&
    levelOptionsOf(cell).some(({ value }) => value === drafted)
    ? drafted
    : isRecorded(cell)
      ? String(cell.level)
      : UNRECORDED_LEVEL;
};

const shownWantsToLearnOf = (draft: MyLevelsDraft, cell: Cell) =>
  draft[cell.skill.id]?.wantsToLearn ?? (isRecorded(cell) && cell.wantsToLearn);

const NOTHING_DRAFTED: MyLevelsDraft = {};

const draftApartFrom = (
  savedCells: ReadonlyArray<Cell>,
  draftedOn: (cell: Cell) => typeof LevelDraft.Type | undefined,
): MyLevelsDraft =>
  Object.fromEntries(
    savedCells.map((cell) => {
      const { level, wantsToLearn } = draftedOn(cell) ?? {};
      return [
        cell.skill.id,
        {
          ...(level !== undefined &&
            level !== shownLevelOf(NOTHING_DRAFTED, cell) && { level }),
          ...(wantsToLearn !== undefined &&
            wantsToLearn !== shownWantsToLearnOf(NOTHING_DRAFTED, cell) && {
              wantsToLearn,
            }),
        },
      ];
    }),
  );

const draftLeftAfterSaving = (
  draft: MyLevelsDraft,
  savedCells: ReadonlyArray<Cell>,
) => draftApartFrom(savedCells, ({ skill }) => draft[skill.id]);

const isLevelLeftUnchosen = (cell: Cell, { level, wantsToLearn }: SkillLevel) =>
  !isRecorded(cell) && level === LEVEL_SENT_WHEN_UNCHOSEN && wantsToLearn;

const draftOfSentLevels = (
  entries: ReadonlyArray<SkillLevel>,
  savedCells: ReadonlyArray<Cell>,
) =>
  draftApartFrom(savedCells, (cell) => {
    const sent = entries.find(({ skillId }) => skillId === cell.skill.id);
    return (
      sent && {
        ...(!isLevelLeftUnchosen(cell, sent) && { level: String(sent.level) }),
        wantsToLearn: sent.wantsToLearn,
      }
    );
  });

const shownEntriesOf = (
  draft: MyLevelsDraft,
  cells: ReadonlyArray<Cell>,
): ReadonlyArray<SkillLevel> =>
  cells.flatMap((cell) => {
    const shownLevel = shownLevelOf(draft, cell);
    const wantsToLearn = shownWantsToLearnOf(draft, cell);
    const level =
      Level.literals.find((each) => String(each) === shownLevel) ??
      (wantsToLearn ? LEVEL_SENT_WHEN_UNCHOSEN : undefined);
    return level === undefined
      ? []
      : [{ skillId: cell.skill.id, level, wantsToLearn }];
  });

export const teamShownWhileSaving = (
  team: TeamDetail,
  myUserId: string,
  submission: Mutation.Model,
) =>
  Mutation.Model.is("Submitting")(submission)
    ? Option.match(Mutation.sentLevelsOf(submission), {
        onNone: () => team,
        onSome: (entries) => withMyLevels(team, myUserId, entries),
      })
    : team;

const MyLevelsFormProps = Schema.Struct({
  saved: TeamPage.fields.team,
  myUserId: Schema.String,
  submission: Mutation.Model,
});
type MyLevelsFormProps = typeof MyLevelsFormProps.Type;

const savedCellsOf = ({ saved, myUserId }: MyLevelsFormProps) =>
  myCellsOf(saved, myUserId);

const shownCellsOf = ({ saved, myUserId, submission }: MyLevelsFormProps) =>
  myCellsOf(teamShownWhileSaving(saved, myUserId, submission), myUserId);

const MyLevelsFormMessage = UiSchema.TaggedEnum({
  Edited: { skillId: Schema.String, edited: LevelDraft },
  Submitted: {},
  Saved: {},
});
type MyLevelsFormMessage = typeof MyLevelsFormMessage.Type;

const MyLevelsFormEvents = UiSchema.TaggedEnum({
  Submitted: { entries: Schema.Array(SkillLevel) },
});

const myLevelRowView = (
  h: Html.H<MyLevelsFormMessage>,
  draft: MyLevelsDraft,
  cell: Cell,
) => {
  const { id, name } = cell.skill;
  const edit = (edited: typeof LevelDraft.Type) =>
    MyLevelsFormMessage.Edited({ skillId: id, edited });
  return h.li
    .key(id)
    .class("flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 py-2 text-sm")
    .children(
      h.span.class("min-w-32 font-medium").children(name),
      selectView(h, {
        id: `my-level-${id}`,
        label: `${name} のレベル`,
        value: shownLevelOf(draft, cell),
        options: levelOptionsOf(cell),
        onChange: (level) => edit({ level }),
        look: "levelSymbol",
      }),
      checkboxView(h, {
        id: `wants-to-learn-${id}`,
        label: "学びたい",
        accessibleName: `${name} を学びたい`,
        isChecked: shownWantsToLearnOf(draft, cell),
        onToggle: (wantsToLearn) => edit({ wantsToLearn }),
      }),
    );
};

const MyLevelsForm = Html.component({
  name: "MyLevelsForm",
  props: MyLevelsFormProps,
  model: Schema.Struct({ draft: MyLevelsDraft }),
  message: MyLevelsFormMessage,
  events: MyLevelsFormEvents,
}).make({
  init: ({ props }) => ({
    draft: Option.match(Mutation.sentLevelsOf(props.submission), {
      onNone: () => NOTHING_DRAFTED,
      onSome: (entries) => draftOfSentLevels(entries, savedCellsOf(props)),
    }),
  }),
  onPropsChange: (props, previous) =>
    Option.isSome(
      Mutation.sentLevelsOf(
        Mutation.savedBetween(previous.submission, props.submission),
      ),
    )
      ? MyLevelsFormMessage.Saved()
      : undefined,
  update: {
    Edited: ($, { skillId, edited }) =>
      $.evolve({ draft: (draft) => draftedWith(draft, skillId, edited) }),
    Submitted: ($) =>
      $.emit(
        MyLevelsFormEvents.Submitted({
          entries: shownEntriesOf($.model.draft, shownCellsOf($.props)),
        }),
      ),
    Saved: ($) =>
      $.evolve({
        draft: (draft) => draftLeftAfterSaving(draft, savedCellsOf($.props)),
      }),
  },
  view: (h, { draft }) => {
    const cells = shownCellsOf(h.props);
    if (cells.length === 0) {
      return h.text("");
    }
    return sectionView(
      h,
      {
        title: "自分のレベル",
        description: "記入すると星取表の自分の行に出ます",
      },
      h.form
        .class("space-y-4 px-6 pb-6")
        .on("submit", MyLevelsFormMessage.Submitted())
        .children(
          h.ul
            .class("divide-y border-y")
            .children(
              Array.map(cells, (cell) => myLevelRowView(h, draft, cell)),
            ),
          h.div.class("flex flex-wrap items-center gap-x-4 gap-y-2").children(
            submittingButtonView(h, {
              look: "primarySmall",
              type: "submit",
              label: "保存",
              submission: h.props.submission,
              isBlocked: false,
            }),
            rejectionAlertView(h, h.props.submission),
          ),
        ),
    );
  },
});

export const myLevelsFormView = <M>(
  h: Html.H<M>,
  {
    onSubmit,
    ...props
  }: MyLevelsFormProps & {
    onSubmit: (entries: ReadonlyArray<SkillLevel>) => M;
  },
) =>
  MyLevelsForm(h, {
    props,
    onEmit: ({ entries }) => onSubmit(entries),
    fallback: (failure) => crashView(failure, h),
  });
