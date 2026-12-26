type Heredoc = Readonly<{
  end: string;
  isIndented: boolean;
  isExpanded: boolean;
  isInSubstitution: boolean;
  reader: readonly string[];
}>;
type ReadAs = "commands" | "text";
type Rule = readonly [pattern: RegExp, read: (taken: string) => void];

const ARITHMETIC = /\(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\)/y;
const RUNS_ITS_INPUT = /^(?:.*\/)?(?:(?:ba|da|k|z)?sh|su|ssh|eval)$/;

const scriptsRunBy = (words: readonly string[]) => {
  const runner = words.findIndex((word) => RUNS_ITS_INPUT.test(word));
  return runner === -1 ? [] : [words.slice(runner + 1).join(" ")];
};

export const commandsIn = (
  script: string,
  readAs: ReadAs = "commands",
): string[][] => {
  const commands: string[][] = [];
  const nested: string[][] = [];
  const heredocs: Heredoc[] = [];
  let at = 0;

  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const taken = pattern.exec(script)?.[0];
    at += taken?.length ?? 0;
    return taken;
  };

  const takeEnd = (end: RegExp) => {
    if (take(end) === undefined) {
      throw new Error(`${end.source} で閉じていない`);
    }
  };

  const takeUpTo = (content: RegExp, end: RegExp) => {
    const taken = take(content) ?? "";
    takeEnd(end);
    return taken;
  };

  const takeEscaped = (pattern: RegExp) =>
    take(pattern)?.slice(1).replace("\n", "");

  const readBy = (rules: readonly Rule[]) =>
    rules.some(([pattern, read]) => {
      const taken = take(pattern);
      if (taken !== undefined) {
        read(taken);
      }
      return taken !== undefined;
    });

  const readInside = (inside: string, as: ReadAs) => {
    nested.push(...commandsIn(inside, as));
  };

  const readInput = (reader: readonly string[], input: string) => {
    if (reader.some((word) => RUNS_ITS_INPUT.test(word))) {
      readInside(input, "commands");
    }
  };

  const takeHeredocBody = ({ end, isIndented, isInSubstitution }: Heredoc) => {
    const start = at;
    const isEnd = (line: string) =>
      line === end || (isInSubstitution && line.startsWith(`${end})`));
    while (at < script.length) {
      if (isIndented) {
        take(/\t*/y);
      }
      const lineStart = at;
      if (isEnd(take(/[^\n]*/y) ?? "")) {
        at = lineStart + end.length;
        return script.slice(start, lineStart);
      }
      take(/\n/y);
    }
    return script.slice(start);
  };

  const readHeredoc = (heredoc: Heredoc) => {
    const body = takeHeredocBody(heredoc);
    readInput(heredoc.reader, body);
    if (heredoc.isExpanded) {
      readInside(body, "text");
    }
  };

  const EXPANSIONS: readonly Rule[] = [
    [
      new RegExp(`\\$${ARITHMETIC.source}`, "y"),
      (taken) => readInside(taken.slice(3, -2), "text"),
    ],
    [
      /\$\(/y,
      () => {
        readCommands(")");
        takeEnd(/\)/y);
      },
    ],
    [
      /`/y,
      () => readInside(takeUpTo(/(?:[^`\\]|\\[\s\S])*/y, /`/y), "commands"),
    ],
    [
      /\$\{(?:[^{}]|\{[^{}]*\})*\}/y,
      (taken) => readInside(taken.slice(2, -1), "text"),
    ],
    [/\$(?:\w+|[@*#?$!-])/y, () => {}],
  ];

  const takeExpansion = () => {
    const start = at;
    return readBy(EXPANSIONS) ? script.slice(start, at) : undefined;
  };

  const readText = (literal: RegExp) => {
    let text = "";
    let part: string | undefined = "";
    while (part !== undefined) {
      text += part;
      part = takeExpansion() ?? takeEscaped(/\\["\\$`\n]/y) ?? take(literal);
    }
    return text;
  };

  const readQuoted = () => {
    const text = readText(/[^"\\$`]+|[\\$]/y);
    takeEnd(/"/y);
    return text;
  };

  const readWord = () => {
    const parts: string[] = [];
    const add = (part: string) => {
      parts.push(part);
    };
    const quotes: readonly Rule[] = [
      [/'/y, () => add(takeUpTo(/[^']*/y, /'/y))],
      [/\$'/y, () => add(takeUpTo(/(?:[^'\\]|\\[\s\S])*/y, /'/y))],
      [/\$?"/y, () => add(readQuoted())],
    ];
    const addUnquoted = () => {
      const part =
        takeExpansion() ??
        takeEscaped(/\\[\s\S]/y) ??
        take(/[^\s;&|()<>`'"\\$]+|\$/y);
      return part !== undefined && parts.push(part) > 0;
    };
    while (readBy(quotes) || addUnquoted()) {}
    return parts.length === 0 ? undefined : parts.join("");
  };

  const readCommands = (end?: ")") => {
    let words: string[] = [];
    let openParentheses = 0;
    const finish = () => {
      commands.push(words);
      words = [];
    };
    const moveInParentheses = (step: 1 | -1) => {
      openParentheses += step;
      finish();
    };
    const rules: readonly Rule[] = [
      [/(?:[ \t\r]|\\\n)+|#[^\n]*/y, () => {}],
      [
        /\n/y,
        () => {
          finish();
          heredocs.splice(0).forEach(readHeredoc);
        },
      ],
      [ARITHMETIC, (taken) => readInside(taken.slice(2, -2), "text")],
      [/[<>]?\(/y, () => moveInParentheses(1)],
      [/\)/y, () => moveInParentheses(-1)],
      [
        /\d*<<(?!<)-?[ \t]*/y,
        (operator) => {
          const start = at;
          heredocs.push({
            end: readWord() ?? "",
            isIndented: operator.includes("-"),
            isExpanded: !/['"\\]/.test(script.slice(start, at)),
            isInSubstitution: end !== undefined,
            reader: words,
          });
        },
      ],
      [/\d*<<<[ \t]*/y, () => readInput(words, readWord() ?? "")],
      [/(?:\d*(?:>>?|<)|&>>?)[&|]?[ \t]*/y, () => readWord()],
      [/[;&|]/y, finish],
    ];
    const isAtEnd = () => openParentheses === 0 && script[at] === end;
    while (at < script.length && !isAtEnd()) {
      if (!readBy(rules)) {
        words.push(readWord() ?? take(/[\s\S]/y) ?? "");
      }
    }
    finish();
  };

  if (readAs === "text") {
    readText(/[^\\$`]+|[\\$]/y);
  } else {
    readCommands();
  }
  return [
    ...commands,
    ...nested,
    ...commands.flatMap(scriptsRunBy).flatMap((inner) => commandsIn(inner)),
  ];
};
