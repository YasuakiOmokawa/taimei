import type { Level } from "../../../src/spa-contract";

export const levels: Record<Level, { symbol: string; label: string }> = {
  0: { symbol: "", label: "未経験" },
  1: { symbol: "△", label: "支援があればできる" },
  2: { symbol: "○", label: "一人でできる" },
  3: { symbol: "◎", label: "教えられる" },
};

export const UNRECORDED_MARK = "—";

export const symbolOrBlank = (symbol: string) => symbol || "空欄";

export const LEVEL_SENT_WHEN_UNCHOSEN = 0;
