import { expect, it } from "vitest";
import { commandsIn } from "../shell-commands";

const wordsIn = (script: string) =>
  commandsIn(script).filter((words) => words.length > 0);

it.each<[script: string, commands: string[][]]>([
  ["a b; c && d | e & f", [["a", "b"], ["c"], ["d"], ["e"], ["f"]]],
  [`a "b c" 'd "e"' f\\ g`, [["a", "b c", 'd "e"', "f g"]]],
  [`a"b"'c'd "" ''`, [["abcd", "", ""]]],
  [`a "b \\"c\\" \\n"`, [["a", 'b "c" \\n']]],
  ["a $'it\\'s' b", [["a", "it\\'s", "b"]]],
  ["a \\\n  b\\\nc", [["a", "bc"]]],
  ["a # it's\nb", [["a"], ["b"]]],
  ["a#b", [["a#b"]]],
  [`a "$X" \${Y:-z} $1 $`, [["a", "$X", "${Y:-z}", "$1", "$"]]],
  [
    `a "$(b "c")" d`,
    [
      ["b", "c"],
      ["a", `$(b "c")`, "d"],
    ],
  ],
  ["a $(b (c)) d", [["b"], ["c"], ["a", "$(b (c))", "d"]]],
  [
    "a `b c` d",
    [
      ["a", "`b c`", "d"],
      ["b", "c"],
    ],
  ],
  ["a $((1 << 2))\nb", [["a", "$((1 << 2))"], ["b"]]],
  ["((a = 1 << 2)); b", [["b"]]],
  ["a ${X:-$(b)}", [["a", "${X:-$(b)}"], ["b"]]],
  ["a <<E\n$(b) it's\nE", [["a"], ["b"]]],
  ["a <<'E'\n$(b)\nE", [["a"]]],
  ["a <<E\nE) b\nE\nc", [["a"], ["c"]]],
  ["bash <<E\na\nE", [["bash"], ["a"]]],
  ["bash <<<'a; b'", [["bash"], ["a"], ["b"]]],
  ["a <(b) c", [["b"], ["a", "<(b)", "c"]]],
  [
    "a 'b; c' | bash",
    [["a", "b; c"], ["bash"], ["a", "b"], ["c"], ["a", "b"], ["c"]],
  ],
  ["a 'b; c' | d", [["a", "b; c"], ["d"]]],
  ["a >b 2>&1 <c >>d &>e f <<<g", [["a", "f"]]],
  ["a <<E b\nit's c\nE\nd", [["a", "b"], ["d"]]],
  ["a <<'E'\nEE\nE\nb", [["a"], ["b"]]],
  ["a <<-E\n\tb\n\tE\nc", [["a"], ["c"]]],
  ["a <<E <<F\nb'\nE\nc'\nF\nd", [["a"], ["d"]]],
  ["a $(b <<E\nit's\nE\n) c", [["b"], ["a", "$(b <<E\nit's\nE\n)", "c"]]],
  ["a $(b <<E\nit's\nE) c", [["b"], ["a", "$(b <<E\nit's\nE)", "c"]]],
  [
    "bash -ec -- 'a; b'",
    [["bash", "-ec", "--", "a; b"], ["-ec", "--", "a"], ["b"]],
  ],
  ["eval a 'b; c'", [["eval", "a", "b; c"], ["a", "b"], ["c"]]],

  ["a) b", [["a"], ["b"]]],
])("%j を、command ごとの単語に分ける", (script, commands) => {
  expect(wordsIn(script)).toEqual(commands);
});

it.each([`a "b`, "a 'b", "a $(b", "a `b"])(
  "閉じていない %s は、読まずに投げる",
  (script) => {
    expect(() => commandsIn(script)).toThrow("で閉じていない");
  },
);

it("eval を重ねても、読む command は重ねた数より増えない", () => {
  expect(commandsIn(`${"eval ".repeat(40)}a`)).toHaveLength(41);
});
