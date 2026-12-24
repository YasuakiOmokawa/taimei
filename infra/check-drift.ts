import { spawnSync } from "node:child_process";
import { Events } from "alchemy";
import { Match, Schema } from "effect";
import { parseStage } from "./stages";

const decodeLogLine = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("event"), data: Events.Event }),
      Schema.Struct({ kind: Schema.Literals(["log", "output", "run"]) }),
    ]),
  ),
);

type PlannedOperation = { readonly target: string; readonly action: string };

const plannedOperationsOf: (
  event: Events.Event,
) => readonly PlannedOperation[] = Match.type<Events.Event>().pipe(
  Match.discriminators("type")({
    "plan.resource.completed": ({ fqn, action, bindings }) => [
      { target: fqn, action },
      ...bindings.map((binding) => ({
        target: `${fqn}/${binding.sid}`,
        action: binding.action,
      })),
    ],
    "plan.action.completed": ({ fqn, action }) => [{ target: fqn, action }],
  }),
  Match.orElse(() => []),
);

export const differingOperations = (jsonLog: string): string[] => {
  const events = jsonLog
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => decodeLogLine(line))
    .flatMap((record) => (record.kind === "event" ? [record.data] : []));
  if (
    !events.some(
      (event) => event.type === "plan.phase" && event.phase === "plan-ready",
    )
  ) {
    throw new Error(
      "alchemy の出力に、plan を終えた event が無い (出力の形が変わった)",
    );
  }
  return events
    .flatMap(plannedOperationsOf)
    .filter(({ action }) => action !== "noop")
    .map(({ target, action }) => `[${target}] ${action}`);
};

const ALCHEMY_TIMEOUT_MS = 10 * 60 * 1000;

const runAlchemy = (
  args: readonly string[],
  { stage, cwd }: { readonly stage: string; readonly cwd: string },
): string => {
  const result = spawnSync(
    "bunx",
    [
      "alchemy",
      ...args,
      "--stage",
      stage,
      "--no-input",
      "--log-format",
      "json",
    ],
    {
      cwd,
      encoding: "utf8",
      timeout: ALCHEMY_TIMEOUT_MS,
      env: { ...process.env, ALCHEMY_TELEMETRY_DISABLED: "1" },
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    console.error(`${result.stdout}\n${result.stderr}`);
    throw new Error(`alchemy ${args[0]} exited with ${result.status}`);
  }
  return result.stderr;
};

export const differencesFrom = (
  definition: string,
  target: { readonly stage: string; readonly cwd: string },
): string[] => [
  ...differingOperations(runAlchemy(["plan", definition], target)),
  ...differingOperations(runAlchemy(["drift", "--config", definition], target)),
];

if (import.meta.main) {
  const differences = differencesFrom("infra/alchemy.run.ts", {
    stage: parseStage(process.argv[2] ?? ""),
    cwd: process.cwd(),
  });
  for (const difference of differences) {
    console.error(`DRIFT: ${difference}`);
  }
  if (differences.length > 0) {
    process.exit(1);
  }
}
