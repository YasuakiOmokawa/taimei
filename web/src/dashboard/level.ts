import { Level, type SkillLevel } from "../../../src/spa-contract";
import type { Cell } from "./skill-matrix";

export const levels: Record<Level, { symbol: string; label: string }> = {
  0: { symbol: "", label: "未経験" },
  1: { symbol: "△", label: "支援があればできる" },
  2: { symbol: "○", label: "一人でできる" },
  3: { symbol: "◎", label: "教えられる" },
};

export const UNRECORDED_MARK = "—";

export const symbolOrBlank = (symbol: string) => symbol || "空欄";

export const levelFromSelectValue = (value: string): Level | undefined =>
  Level.literals.find((level) => String(level) === value);

export const LEVEL_SENT_WHEN_UNCHOSEN = 0;

export const levelEntriesOf = (
  cells: readonly Cell[],
  selectValueOf: (cell: Cell) => string,
  wantsToLearnOf: (cell: Cell) => boolean,
): SkillLevel[] =>
  cells.flatMap((cell) => {
    const wantsToLearn = wantsToLearnOf(cell);
    const level =
      levelFromSelectValue(selectValueOf(cell)) ??
      (wantsToLearn ? LEVEL_SENT_WHEN_UNCHOSEN : undefined);
    return level === undefined
      ? []
      : [{ skillId: cell.skill.id, level, wantsToLearn }];
  });
