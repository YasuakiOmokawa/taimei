import { afterEach, expect, it, vi } from "vitest";
import { runChecks, selectedChecks } from "../check";
import type { Check } from "../checks";

const printed = vi.spyOn(console, "log").mockImplementation(() => {});
afterEach(() => printed.mockClear());

const lines = () =>
  printed.mock.calls
    .map(([text]) => String(text).replace(/ \d+\.\d+s/, ""))
    .toSorted();

it("用意は、要る検査がいくつあっても 1 回だけ流し、通った検査は件数だけを出す", async () => {
  const passed = await runChecks(
    {
      unit: { command: "echo 詳細; echo ' Tests  3 passed'", needs: ["db"] },
      e2e: { command: "echo '  2 passed (1s)'", needs: ["db"] },
    },
    { db: "echo 起こした" },
  );

  expect(passed).toBe(true);
  expect(lines()).toEqual([
    "✓ db",
    "✓ e2e\n  2 passed (1s)",
    "✓ unit\n Tests  3 passed",
  ]);
});

it("1 つ落ちても、出力の全部を出し、ほかの検査は最後まで流し、全体は失敗にする", async () => {
  const passed = await runChecks(
    {
      lint: { command: "echo 理由; echo 詳細 >&2; exit 2" },
      unit: { command: "sleep 0.2; echo ' Tests  3 passed'" },
    },
    {},
  );

  expect(passed).toBe(false);
  expect(lines()).toEqual(["✓ unit\n Tests  3 passed", "✗ lint\n理由\n詳細\n"]);
});

it("用意が失敗すると、それが要る検査は流さずに失敗にする", async () => {
  const passed = await runChecks(
    { bundle: { command: "echo 流した", needs: ["build"] } },
    { build: "echo build の理由; exit 1" },
  );

  expect(passed).toBe(false);
  expect(lines()).toEqual([
    "✗ build\nbuild の理由\n",
    "✗ bundle 用意が失敗したので流していない",
  ]);
});

it("やり直して通った試験があると、どの試験かが分かるように出力の全部を出す", async () => {
  await runChecks(
    {
      e2e: {
        command: "echo '  1 flaky'; echo '    a.spec.ts'; echo '  2 passed'",
      },
    },
    {},
  );

  expect(lines()).toEqual(["✓ e2e\n  1 flaky\n    a.spec.ts\n  2 passed\n"]);
});

it.each([
  [["--job", "test"], ["unit"]],
  [["--job", "e2e"], ["e2e"]],
  [
    ["lint", "unit"],
    ["lint", "unit"],
  ],
])("bun run check %j は %j を流す", (args, names) => {
  expect(Object.keys(selectedChecks(args))).toEqual(names);
});

it.each([
  [["unti"], "流せる検査が無い: unti "],
  [["--job", "tset"], "流せる検査が無い: --job tset "],
  [["--job", "test", "lint"], "流せる検査が無い: --job test lint "],
])(
  "bun run check %j は、何も流さずに通ったことにせず、使える名前を出す",
  (args, reason) => {
    expect(() => selectedChecks(args)).toThrow(reason);
  },
);

it("CI の job に割り当てていない検査は、型検査で落ちる", () => {
  // @ts-expect-error job が無い
  const unassigned: Check = { command: "true" };
  expect(unassigned).toEqual({ command: "true" });
});
