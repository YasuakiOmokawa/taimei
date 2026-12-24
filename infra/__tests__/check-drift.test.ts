import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Events } from "alchemy";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

describe("alchemy の plan と drift の JSON の log を読む", () => {
  it("noop だけなら差は無い", () => {
    expect(
      differingOperations(
        linesOf(
          resourceLine("App", "noop", [{ sid: "AUTH", action: "noop" }]),
          PLAN_READY,
        ),
      ),
    ).toEqual([]);
  });

  it("noop 以外の操作を、資源・binding・action のどれでも差として返す", () => {
    expect(
      differingOperations(
        linesOf(
          resourceLine("App", "update", [
            { sid: "AUTH", action: "noop" },
            { sid: "FLAGS", action: "create" },
          ]),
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

  it("log の行と、JSON でない行は差と数えない", () => {
    expect(
      differingOperations(
        linesOf(
          "[12:00:00.000] INFO: [App] update",
          JSON.stringify({
            kind: "log",
            data: { message: "[App] update", cause: null },
          }),
          PLAN_READY,
        ),
      ),
    ).toEqual([]);
  });

  it("plan を終えた event が無い出力は、形が変わったとして失敗する", () => {
    expect(() =>
      differingOperations(linesOf(resourceLine("App", "noop"))),
    ).toThrow("出力の形が変わった");
  });

  it("alchemy の schema に合わない event は、読み飛ばさずに失敗する", () => {
    expect(() =>
      differingOperations(
        linesOf(
          JSON.stringify({ kind: "event", data: { type: "plan.renamed" } }),
          PLAN_READY,
        ),
      ),
    ).toThrow();
  });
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

describe("入っている版の alchemy を、手元の state だけの stack に流す", () => {
  const target = { stage: "test", cwd: "" };

  beforeEach(() => {
    target.cwd = mkdtempSync(path.join(tmpdir(), "taimei-drift-"));
    symlinkSync(
      path.resolve(import.meta.dirname, "../../node_modules"),
      path.join(target.cwd, "node_modules"),
    );
  });

  afterEach(() => {
    rmSync(target.cwd, { recursive: true, force: true });
  });

  const define = (resources: string) => {
    writeFileSync(path.join(target.cwd, "stack.ts"), stackWith(resources));
  };

  it("deploy の前は create、後は差が無く、定義から消すと delete を返す", {
    timeout: 60_000,
  }, () => {
    define('yield* Alchemy.Random("Secret", {});');
    expect(differencesFrom("stack.ts", target)).toEqual(["[Secret] create"]);

    const deployed = spawnSync(
      "bunx",
      ["alchemy", "deploy", "stack.ts", "--stage", "test", "--yes"],
      {
        cwd: target.cwd,
        encoding: "utf8",
        env: { ...process.env, ALCHEMY_TELEMETRY_DISABLED: "1" },
      },
    );
    expect(deployed.status, deployed.stderr).toBe(0);
    expect(differencesFrom("stack.ts", target)).toEqual([]);

    define("");
    expect(differencesFrom("stack.ts", target)).toEqual(["[Secret] delete"]);
  });
});
