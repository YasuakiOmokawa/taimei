import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Events } from "alchemy";
import { expect, it, onTestFinished } from "vitest";
import { differencesFrom, differingOperations } from "../check-drift";

const eventLine = (data: Events.Event) =>
  JSON.stringify({ kind: "event", data });

const PLAN_READY = eventLine({ type: "plan.phase", phase: "plan-ready" });

const resourceLine = (
  fqn: string,
  action: Events.PlannedResource["action"],
  bindings: Events.PlannedResource["bindings"] = [],
) =>
  eventLine({
    type: "plan.resource.completed",
    fqn,
    logicalId: fqn,
    resourceType: "Test",
    action,
    bindings,
    completed: 1,
    total: 1,
  });

const linesOf = (...lines: readonly string[]) => `${lines.join("\n")}\n`;

it("noop 以外の操作を資源・binding・action のどれでも差として返し、log の行と JSON でない行は数えない", () => {
  expect(
    differingOperations(
      linesOf(
        "[12:00:00.000] INFO: [App] update",
        JSON.stringify({
          kind: "log",
          data: { message: "[App] update", cause: null },
        }),
        resourceLine("App", "update", [
          { sid: "AUTH", action: "noop" },
          { sid: "FLAGS", action: "create" },
        ]),
        resourceLine("Unchanged", "noop"),
        resourceLine("Store", "delete"),
        eventLine({
          type: "plan.action.completed",
          fqn: "Migrate",
          logicalId: "Migrate",
          actionType: "Test",
          action: "run",
          completed: 1,
          total: 1,
        }),
        PLAN_READY,
      ),
    ),
  ).toEqual([
    "[App] update",
    "[App/FLAGS] create",
    "[Store] delete",
    "[Migrate] run",
  ]);
});

it("plan を終えた event が無い出力と、alchemy の schema に合わない event は、読み飛ばさずに失敗する", () => {
  expect(() =>
    differingOperations(linesOf(resourceLine("App", "noop"))),
  ).toThrow("出力の形が変わった");
  expect(() =>
    differingOperations(
      linesOf(
        JSON.stringify({ kind: "event", data: { type: "plan.renamed" } }),
        PLAN_READY,
      ),
    ),
  ).toThrow(/plan\.phase/);
});

const stackWith = (resources: string) => `import * as Alchemy from "alchemy";
import { Effect, Layer } from "effect";

export default Alchemy.Stack(
  "check-drift-test",
  {
    providers: Layer.mergeAll(Alchemy.RandomProvider()),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    ${resources}
  }),
);
`;

it("入っている版の alchemy を手元の state だけの stack に流すと、deploy の前は create、後は差が無く、定義から消すと delete を返す", {
  timeout: 60_000,
}, () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "taimei-drift-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  symlinkSync(
    path.resolve(import.meta.dirname, "../../node_modules"),
    path.join(cwd, "node_modules"),
  );
  const differencesWith = (resources: string) => {
    writeFileSync(path.join(cwd, "stack.ts"), stackWith(resources));
    return differencesFrom("stack.ts", { stage: "test", cwd });
  };
  const secret = 'yield* Alchemy.Random("Secret", {});';

  expect(differencesWith(secret)).toEqual(["[Secret] create"]);
  const deployed = spawnSync(
    "bunx",
    ["alchemy", "deploy", "stack.ts", "--stage", "test", "--yes"],
    {
      cwd,
      encoding: "utf8",
      env: { ...process.env, ALCHEMY_TELEMETRY_DISABLED: "1" },
    },
  );
  expect(deployed.status, deployed.stderr).toBe(0);
  expect(differencesWith(secret)).toEqual([]);
  expect(differencesWith("")).toEqual(["[Secret] delete"]);
});
