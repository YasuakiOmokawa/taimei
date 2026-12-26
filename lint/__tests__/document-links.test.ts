import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { repoFiles } from "../../src/__tests__/repo-files";

const withoutCodeBlocks = (markdown: string) =>
  markdown.replace(/^ *```[\s\S]*?^ *```/gm, "");

const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "")
    .replaceAll(" ", "-");

const anchorsOf = (markdown: string) =>
  [...withoutCodeBlocks(markdown).matchAll(/^#+ +(.+?) *$/gm)].map(
    ([, heading]) => anchorOf(heading),
  );

const relativeLinksOf = (markdown: string) =>
  [
    ...withoutCodeBlocks(markdown)
      .replace(/`[^`\n]*`/g, "")
      .matchAll(/\]\(([^)\s]+)/g),
  ]
    .map(([, target]) => target)
    .filter((target) => !/^[a-z]+:/.test(target));

const brokenLinksOf = (document: string, markdown: string) =>
  relativeLinksOf(markdown).filter((target) => {
    const [file, anchor] = target.split("#");
    const linked = path.join(path.dirname(document), file);
    if (file && !existsSync(linked)) {
      return true;
    }
    if (!anchor || (file && !file.endsWith(".md"))) {
      return false;
    }
    const linkedMarkdown = file ? readFileSync(linked, "utf8") : markdown;
    return !anchorsOf(linkedMarkdown).includes(anchor);
  });

it.each(repoFiles("*.md"))(
  "%s の相対 link は、在る file と見出しを指す",
  (document) => {
    expect(brokenLinksOf(document, readFileSync(document, "utf8"))).toEqual([]);
  },
);

it("無い file と無い見出しを指す link だけを挙げ、外の link と code の中は見ない", () => {
  const markdown = `
## 上の \`節\` (#1)
[在る](../../README.md) [在る](#上の-節-1) [在る](../../package.json#L1)
[外](https://example.com/none.md) \`[code](./none.md)\`
[無い](./none.md "題") [無い](#下の節) [無い](../../README.md#下の節)
   \`\`\`md
   [code](./none.md)
   \`\`\`
\`\`\`md
## 下の節
\`\`\`
`;

  expect(brokenLinksOf("docs/adr/example.md", markdown)).toEqual([
    "./none.md",
    "#下の節",
    "../../README.md#下の節",
  ]);
});

it("CLAUDE.md が backtick で書く path は在る", () => {
  const written = [
    ...readFileSync("CLAUDE.md", "utf8").matchAll(/`([^`\s]+\/[^`\s]*)`/g),
  ].map(([, file = ""]) => file);

  expect(written.filter((file) => !existsSync(file))).toEqual([]);
});
