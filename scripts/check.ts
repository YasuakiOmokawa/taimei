import { spawn } from "node:child_process";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { CHECKS, type Check, PREPARATIONS } from "./checks";

const KEPT_WHEN_PASSED = /^\s*(Tests\s|\d+ (passed|skipped)|PostgreSQL \d)/;
const PASSED_ONLY_AFTER_RETRY = /^\s*\d+ flaky/m;

const running = new Map<string, () => void>();

const passes = async (name: string, command: string) => {
  const startedAt = performance.now();
  const output: Buffer[] = [];
  const child = spawn("bash", ["-c", command], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => output.push(chunk));
  }
  running.set(name, () => {
    console.log(`… ${name} は終わっていない\n${Buffer.concat(output)}`);
    child.kill();
  });
  const passed = await new Promise<boolean>((resolve) => {
    child.on("close", (code) => resolve(code === 0));
  });
  running.delete(name);
  const seconds = ((performance.now() - startedAt) / 1_000).toFixed(1);
  const text = stripVTControlCharacters(Buffer.concat(output).toString());
  const shown =
    passed && !PASSED_ONLY_AFTER_RETRY.test(text)
      ? text.split("\n").filter((line) => KEPT_WHEN_PASSED.test(line))
      : [text];
  console.log(
    [`${passed ? "✓" : "✗"} ${name} ${seconds}s`, ...shown].join("\n"),
  );
  return passed;
};

export const runChecks = async <Preparation extends string>(
  checks: Readonly<
    Record<
      string,
      { readonly command: string; readonly needs?: readonly Preparation[] }
    >
  >,
  preparations: Readonly<Record<Preparation, string>>,
) => {
  const prepared = new Map<Preparation, Promise<boolean>>();
  const prepare = (name: Preparation) => {
    const preparation = prepared.get(name) ?? passes(name, preparations[name]);
    prepared.set(name, preparation);
    return preparation;
  };
  const results = await Promise.all(
    Object.entries(checks).map(async ([name, { command, needs = [] }]) => {
      const ready = await Promise.all(needs.map(prepare));
      if (ready.includes(false)) {
        console.log(`✗ ${name} 用意が失敗したので流していない`);
        return false;
      }
      return passes(name, command);
    }),
  );
  return !results.includes(false);
};

export const selectedChecks = (args: readonly string[]) => {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { job: { type: "string" } },
    allowPositionals: true,
  });
  const all: readonly (readonly [string, Check])[] = Object.entries(CHECKS);
  const { job } = values;
  const ofJob = all.filter(
    ([, check]) => job === undefined || check.job === job,
  );
  const unknown = positionals.filter(
    (name) => !ofJob.some(([known]) => known === name),
  );
  if (ofJob.length === 0 || unknown.length > 0) {
    throw new Error(
      `流せる検査が無い: ${args.join(" ")} (使えるのは ${all.map(([name, check]) => `--job ${check.job} ${name}`).join("、")})`,
    );
  }
  return Object.fromEntries(
    ofJob.filter(
      ([name]) => positionals.length === 0 || positionals.includes(name),
    ),
  );
};

if (import.meta.main) {
  const checks = selectedChecks(process.argv.slice(2));
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      for (const showAndStop of running.values()) {
        showAndStop();
      }
    });
  }
  process.exitCode = (await runChecks(checks, PREPARATIONS)) ? 0 : 1;
}
