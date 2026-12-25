import { Array } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { cardMessageView } from "../shared/ui/card-view";
import { levels, symbolOrBlank, UNRECORDED_MARK } from "./level";
import { sectionView } from "./section-view";
import {
  BIAS_RULE,
  type Cell,
  isRecorded,
  type RecordedCell,
  type Roster,
} from "./skill-matrix";

type ReadyRoster = Extract<Roster, { _tag: "MatrixReady" }>;
type Summary = ReadyRoster["summaries"][number];

const MATRIX_INCOMPLETE_MESSAGE =
  "下のスキルを足してメンバーを割り当てると、ここに星取表が出ます";

const WANTS_TO_LEARN_MARK = "学";
const BIAS_LABEL = "偏り";

const recordedCellView = <M>(
  h: Html.H<M>,
  { level, wantsToLearn }: RecordedCell,
) => {
  const { symbol, label } = levels[level];
  return [
    h.span
      .attr("aria-hidden", "true")
      .class("inline-flex items-center gap-1")
      .children(
        h.span.class("font-symbol text-lg leading-none").children(symbol),
        wantsToLearn &&
          h.span
            .class("rounded-md bg-secondary px-1.5 text-xs font-semibold")
            .children(WANTS_TO_LEARN_MARK),
      ),
    h.span
      .class("sr-only")
      .children(wantsToLearn ? `${label}、学びたい` : label),
  ];
};

const unrecordedCellView = <M>(h: Html.H<M>) => [
  h.span
    .attr("aria-hidden", "true")
    .class("text-muted-foreground")
    .children(UNRECORDED_MARK),
  h.span.class("sr-only").children("未記入"),
];

const cellView = <M>(h: Html.H<M>, cell: Cell) =>
  h.td
    .key(cell.skill.id)
    .class("px-3 py-3 text-center")
    .children(
      isRecorded(cell) ? recordedCellView(h, cell) : unrecordedCellView(h),
    );

const summaryRowView = <M>(
  h: Html.H<M>,
  row: Readonly<{
    label: string;
    cellClass: string;
    contentOf: (summary: Summary) => View.Input<M>;
  }>,
  summaries: ReadonlyArray<Summary>,
) =>
  h.tr.children(
    h.th
      .attr("scope", "row")
      .class("px-6 py-3 text-left font-medium")
      .children(row.label),
    Array.map(summaries, (summary) =>
      h.td
        .key(summary.skill.id)
        .class(row.cellClass)
        .children(row.contentOf(summary)),
    ),
  );

const summaryRowsView = <M>(h: Html.H<M>, summaries: ReadonlyArray<Summary>) =>
  h.tfoot.class("border-t").children(
    summaryRowView(
      h,
      {
        label: BIAS_LABEL,
        cellClass: "px-3 py-3 text-center",
        contentOf: ({ isBiased }) =>
          isBiased &&
          h.span
            .class(
              "rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive",
            )
            .children(BIAS_LABEL),
      },
      summaries,
    ),
    summaryRowView(
      h,
      {
        label: "学びたい",
        cellClass: "px-3 py-3 text-center tabular-nums",
        contentOf: ({ wantsToLearnCount }) => String(wantsToLearnCount),
      },
      summaries,
    ),
  );

const LEGEND = [
  ...Array.map(Array.reverse(Object.values(levels)), ({ symbol, label }) => ({
    mark: symbolOrBlank(symbol),
    markClass: "font-symbol font-semibold text-foreground",
    text: label,
  })),
  ...Array.map(
    [
      { mark: UNRECORDED_MARK, text: "未記入" },
      { mark: WANTS_TO_LEARN_MARK, text: "学びたい" },
      {
        mark: BIAS_LABEL,
        text: `${levels[BIAS_RULE.atOrAboveLevel].label}以上の人が ${BIAS_RULE.atMostPeople} 人以下`,
      },
    ],
    (entry) => ({ ...entry, markClass: "font-semibold text-foreground" }),
  ),
];

const legendView = <M>(h: Html.H<M>) =>
  h.p
    .class(
      "flex flex-wrap gap-x-4 gap-y-1 px-6 py-4 text-xs text-muted-foreground",
    )
    .children(
      Array.map(LEGEND, ({ mark, markClass, text }) =>
        h.span.children(h.span.class(markClass).children(mark), ` ${text}`),
      ),
    );

const matrixHeaderView = <M>(h: Html.H<M>, summaries: ReadonlyArray<Summary>) =>
  h.thead.class("border-b text-muted-foreground").children(
    h.tr.children(
      h.th
        .attr("scope", "col")
        .class("min-w-48 px-6 py-3 text-left font-medium")
        .children("メンバー"),
      Array.map(summaries, ({ skill }) =>
        h.th
          .key(skill.id)
          .attr("scope", "col")
          .class("min-w-28 px-3 py-3 text-center font-medium")
          .children(skill.name),
      ),
    ),
  );

const memberRowView = <M>(
  h: Html.H<M>,
  { member, cells }: ReadyRoster["rows"][number],
) =>
  h.tr.key(member.userId).children(
    h.th
      .attr("scope", "row")
      .class("px-6 py-3 text-left font-normal")
      .children(member.name),
    Array.map(cells, (cell) => cellView(h, cell)),
  );

const skillMatrixView = <M>(h: Html.H<M>, { rows, summaries }: ReadyRoster) =>
  h.div
    .class("overflow-x-auto border-y")
    .children(
      h.table
        .class("whitespace-nowrap text-sm")
        .children(
          matrixHeaderView(h, summaries),
          h.tbody
            .class("divide-y")
            .children(Array.map(rows, (row) => memberRowView(h, row))),
          summaryRowsView(h, summaries),
        ),
    );

export const skillMatrixSectionView = <M>(h: Html.H<M>, roster: Roster) =>
  sectionView(
    h,
    { title: "星取表" },
    ...(roster._tag === "MatrixReady"
      ? [skillMatrixView(h, roster), legendView(h)]
      : [cardMessageView(h, MATRIX_INCOMPLETE_MESSAGE)]),
  );
