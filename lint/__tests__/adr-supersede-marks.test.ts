import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const ADR_DIR = path.resolve(import.meta.dirname, "../../docs/adr");

const SUPERSEDE_MARK = /\(#(\d+) で変えた。下の「#\1 で変えたこと」\)/g;

const adrFiles = readdirSync(ADR_DIR).filter((name) => name.endsWith(".md"));

const marksWithoutSectionBelow = (text: string) => {
  const lines = text.split("\n");
  return lines.flatMap((line, index) =>
    [...line.matchAll(SUPERSEDE_MARK)]
      .map(([, issue]) => issue)
      .filter(
        (issue) =>
          !lines
            .slice(index + 1)
            .some((later) => later.startsWith(`## #${issue} で変えたこと`)),
      )
      .map((issue) => `${index + 1}: #${issue}`),
  );
};

it.each(adrFiles)(
  "%s の「#N で変えた」の印は、同じ ADR のその行より下にある「## #N で変えたこと」の節を指す (印だけ付けて節を書き忘れると、読み手は上書きした内容にたどり着けない)",
  (name) => {
    expect(
      marksWithoutSectionBelow(readFileSync(path.join(ADR_DIR, name), "utf8")),
    ).toEqual([]);
  },
);

it("印が指す節が無い ADR の行は、検査が行番号と issue を挙げる", () => {
  expect(
    marksWithoutSectionBelow(
      "- 古い決定 (#9 で変えた。下の「#9 で変えたこと」)\n\n## #8 で変えたこと\n",
    ),
  ).toEqual(["1: #9"]);
});
