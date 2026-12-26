import { diff } from "node:util";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { expect } from "vitest";

type Node = Locator.Node;

const LINE_TAGS = new Set(
  "div p header main footer nav form ul li table thead tbody tfoot tr h1 h2 h3 section".split(
    " ",
  ),
);

const MARK_BY_ROLE: Readonly<Record<string, string>> = {
  alert: "⚠ ",
  status: "… ",
};

const attributeOf = (node: Node, name: string) => node.attrs?.[name];

const has = (node: Node, name: string) => attributeOf(node, name) !== undefined;

const markOf = (node: Node) => {
  const level = /^h([1-6])$/.exec(node.tag ?? "")?.[1];
  if (level !== undefined) {
    return `${"#".repeat(Number(level))} `;
  }
  return node.tag === "li"
    ? "- "
    : (MARK_BY_ROLE[attributeOf(node, "role") ?? ""] ?? "");
};

const imageOf = (node: Node, name: string) =>
  `![${name}](${attributeOf(node, "src")})`;

const linkOf = (node: Node, name: string) => {
  const [image] = Locator.all(node, Locator.tag("img"));
  const content = image ? imageOf(image, name) : name;
  const link = `[${content}](${attributeOf(node, "href")})`;
  const opensSafeNewTab =
    attributeOf(node, "target") === "_blank" &&
    attributeOf(node, "rel") === "noopener noreferrer";
  const leavesDocument = attributeOf(node, "rel") === "external";
  return [
    attributeOf(node, "aria-current") === "page" ? `**${link}**` : link,
    opensSafeNewTab && "↗",
    leavesDocument && "⇱",
  ]
    .filter(Boolean)
    .join("");
};

const buttonOf = (node: Node, name: string) => {
  const text = Locator.textOf(node);
  const isBlocked =
    has(node, "disabled") || attributeOf(node, "aria-disabled") === "true";
  return `‹${text === name ? name : `${text}: ${name}`}›${isBlocked ? "×" : ""}`;
};

const inputOf = (node: Node, name: string) => {
  if (attributeOf(node, "type") === "checkbox") {
    return `[${HtmlLocator.checked(node) === true ? "x" : " "}] ${name}`;
  }
  const value = HtmlLocator.value(node);
  const shown = value
    ? `「${value}」`
    : `（${attributeOf(node, "placeholder")}）`;
  return `${name}${has(node, "required") ? "*" : ""}=${shown}`;
};

export const optionsOf = (select: Node) =>
  Locator.all(select, Locator.tag("option")).map((option) => ({
    value: attributeOf(option, "value"),
    text: Locator.textOf(option),
  }));

const selectOf = (node: Node, name: string) => {
  const options = optionsOf(node);
  const chosen = options.find(({ value }) => value === HtmlLocator.value(node));
  return `${name}=「${chosen?.text}」▾${options.length}`;
};

const rowOf = (node: Node) =>
  `| ${(node.children ?? []).map((cell) => Locator.textOf(cell)).join(" | ")} |`;

const CONTROLS: Readonly<Record<string, (node: Node, name: string) => string>> =
  {
    a: linkOf,
    button: buttonOf,
    input: inputOf,
    select: selectOf,
    img: imageOf,
    svg: () => "",
    tr: rowOf,
  };

export const screenOf = (root: Node): readonly string[] => {
  const linesIn = (container: Node): readonly string[] => {
    const lines: string[] = [];
    const words: string[] = [];
    const endLine = () => {
      const line = words
        .splice(0)
        .filter((word) => word !== "")
        .join(" ");
      if (line !== "") {
        lines.push(line);
      }
    };
    const read = (node: Node) => {
      const control = CONTROLS[node.tag ?? ""];
      const startsLine = LINE_TAGS.has(node.tag ?? "");
      if (startsLine) {
        endLine();
      }
      if (control) {
        words.push(control(node, HtmlLocator.nameOf(root, node)));
      } else if (startsLine) {
        lines.push(...linesIn(node));
      } else if (node.tag === undefined) {
        words.push(node.text?.trim() ?? "");
      } else {
        node.children?.forEach(read);
      }
      if (startsLine) {
        endLine();
      }
    };
    container.children?.forEach(read);
    endLine();
    const [first, ...rest] = lines;
    return first === undefined ? [] : [markOf(container) + first, ...rest];
  };
  return linesIn(root);
};

const ONLY_BEFORE = 1;

const changedLines = (
  before: readonly string[],
  after: readonly string[],
): readonly string[] =>
  diff(before, after).flatMap(([side, line]) =>
    side === 0 ? [] : [`${side === ONLY_BEFORE ? "-" : "+"} ${line}`],
  );

const unindented = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .join("\n");

export const watchScreen = (
  read: () => readonly string[],
  happened: string[] = [],
) => {
  let seen = read();
  const expectNext = (expected: string, lines: readonly string[]) =>
    expect([...happened.splice(0), ...lines].join("\n")).toBe(
      unindented(expected),
    );
  return {
    look: () => {
      happened.splice(0);
      seen = read();
    },
    sends: (requests: string) => expectNext(requests, []),
    sees: (changes: string) => {
      const before = seen;
      seen = read();
      expectNext(changes, changedLines(before, seen));
    },
    shows: (expected: string, shown = read()) => {
      seen = read();
      expectNext(expected, shown);
    },
  };
};
