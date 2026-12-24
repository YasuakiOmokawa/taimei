import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const documents = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "*.md",
    ":!repos",
  ],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((name) => existsSync(name));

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

it.each(documents)(
  "%s の相対 link は、在る file と見出しを指す",
  (document) => {
    expect(brokenLinksOf(document, readFileSync(document, "utf8"))).toEqual([]);
  },
);

it("無い file と無い見出しを指す link だけを挙げる", () => {
  const markdown = [
    "## 上の `節` (#1)",
    "[在る file](../../README.md)",
    "[在る見出し](#上の-節-1)",
    "[在る file の行](../../package.json#L1)",
    "[外の page](https://example.com/none.md)",
    "[無い file](./none.md)",
    "[無い見出し](#下の節)",
    "[ほかの file の無い見出し](../../README.md#下の節)",
    '[題の付いた無い file](./none.md "題")',
    "`[code の中](./none.md)`",
    "   ```md",
    "   [code の中](./none.md)",
    "   ```",
    "```md",
    "## 下の節",
    "```",
  ].join("\n");
  expect(brokenLinksOf("docs/adr/example.md", markdown)).toEqual([
    "./none.md",
    "#下の節",
    "../../README.md#下の節",
    "./none.md",
  ]);
});
