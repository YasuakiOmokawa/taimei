import { Array, Schema } from "effect";
import type { Html } from "effect/ui/html";
import { Level, type SkillLevel } from "../../../src/spa-contract";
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
import type * as Mutation from "./mutation";
import { sectionView } from "./section-view";
import { type Cell, isRecorded } from "./skill-matrix";

export const LevelDraft = Schema.Struct({
  level: Schema.optionalKey(Schema.String),
  wantsToLearn: Schema.optionalKey(Schema.Boolean),
});

export const MyLevelsDraft = Schema.Record(Schema.String, LevelDraft);
export type MyLevelsDraft = typeof MyLevelsDraft.Type;

export const draftedWith = (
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

export const draftLeftAfterSaving = (
  draft: MyLevelsDraft,
  savedCells: ReadonlyArray<Cell>,
) => draftApartFrom(savedCells, ({ skill }) => draft[skill.id]);

const isLevelLeftUnchosen = (cell: Cell, { level, wantsToLearn }: SkillLevel) =>
  !isRecorded(cell) && level === LEVEL_SENT_WHEN_UNCHOSEN && wantsToLearn;

export const draftOfSentLevels = (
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

export const shownEntriesOf = (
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

type MyLevelsForm<M> = Readonly<{
  cells: ReadonlyArray<Cell>;
  draft: MyLevelsDraft;
  saving: Mutation.Model;
  onEdit: (skillId: string, edited: typeof LevelDraft.Type) => M;
  onSubmit: M;
}>;

const myLevelRowView = <M>(
  h: Html.H<M>,
  { draft, onEdit }: MyLevelsForm<M>,
  cell: Cell,
) => {
  const { id, name } = cell.skill;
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
        onChange: (level) => onEdit(id, { level }),
        look: "levelSymbol",
      }),
      checkboxView(h, {
        id: `wants-to-learn-${id}`,
        label: "学びたい",
        accessibleName: `${name} を学びたい`,
        isChecked: shownWantsToLearnOf(draft, cell),
        onToggle: (wantsToLearn) => onEdit(id, { wantsToLearn }),
      }),
    );
};

export const myLevelsFormView = <M>(h: Html.H<M>, form: MyLevelsForm<M>) =>
  sectionView(
    h,
    {
      title: "自分のレベル",
      description: "記入すると星取表の自分の行に出ます",
    },
    h.form
      .class("space-y-4 px-6 pb-6")
      .on("submit", form.onSubmit)
      .children(
        h.ul
          .class("divide-y border-y")
          .children(
            Array.map(form.cells, (cell) => myLevelRowView(h, form, cell)),
          ),
        h.div.class("flex flex-wrap items-center gap-x-4 gap-y-2").children(
          submittingButtonView(h, {
            look: "primarySmall",
            type: "submit",
            label: "保存",
            submission: form.saving,
            isBlocked: false,
          }),
          rejectionAlertView(h, form.saving),
        ),
      ),
  );
