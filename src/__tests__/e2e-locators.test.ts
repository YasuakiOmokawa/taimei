import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const E2E_TESTS = path.resolve(import.meta.dirname, "../../e2e/tests");

const LOCATOR_CALL = /\bgetBy(Role|Label)\(/g;
const LITERAL_NAME: Readonly<Record<string, RegExp>> = {
  Role: /\bname:\s*["`]/,
  Label: /^\s*["`]/,
};

const argumentsAt = (source: string, openParen: number) => {
  let depth = 0;
  for (let index = openParen; index < source.length; index += 1) {
    depth += source[index] === "(" ? 1 : source[index] === ")" ? -1 : 0;
    if (depth === 0) {
      return source.slice(openParen + 1, index);
    }
  }
  return source.slice(openParen + 1);
};

const lineOf = (source: string, index: number) =>
  source.slice(0, index).split("\n").length;

const substringLocators = (file: string) => {
  const source = readFileSync(path.join(E2E_TESTS, file), "utf8");
  return [...source.matchAll(LOCATOR_CALL)]
    .map((match) => ({
      kind: match[1] ?? "",
      line: lineOf(source, match.index),
      args: argumentsAt(source, match.index + match[0].length - 1),
    }))
    .filter(
      ({ kind, args }) =>
        (LITERAL_NAME[kind]?.test(args) ?? false) &&
        !/\bexact:\s*true\b/.test(args),
    )
    .map(({ line, args }) => `${file}:${line} ${args.replace(/\s+/g, " ")}`);
};

it("e2e の getByRole の name と getByLabel に文字列で書く名前は exact: true で引く (既定の部分一致だと、同じ語を含む部品を足しただけで strict mode の違反で落ちる)", () => {
  expect(
    readdirSync(E2E_TESTS)
      .filter((file) => file.endsWith(".ts"))
      .flatMap(substringLocators),
  ).toEqual([]);
});
