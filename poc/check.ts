import { spawn } from "node:child_process";

const BUILD = "bun run build";

const CHECKS = {
  audit: { command: "bun run audit:high" },
  lint: { command: "bun run lint" },
  typecheck: { command: "bun run typecheck" },
  unit: { command: "node_modules/.bin/vitest run -c poc/vitest.config.ts" },
  bundle: { command: "bash poc/bundle.sh", needsBuild: true },
  e2e: { command: "bun poc/e2e.ts", needsBuild: true },
} satisfies Record<string, { command: string; needsBuild?: true }>;

type Check = keyof typeof CHECKS;

const KEPT = /^\s*(TIME|Tests|Duration|\d+ (passed|flaky))\b/;

const isCheck = (name: string): name is Check => Object.hasOwn(CHECKS, name);

const passes = (name: string, command: string) =>
  new Promise<boolean>((resolve) => {
    const started = performance.now();
    const output: Buffer[] = [];
    const child = spawn("bash", ["-c", command], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk: Buffer) => output.push(chunk));
    }
    child.on("close", (code) => {
      const passed = code === 0;
      const text = Buffer.concat(output).toString();
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      const shown =
        passed && !text.includes(" flaky")
          ? text.split("\n").filter((line) => KEPT.test(line))
          : [text];
      console.log(
        [`${passed ? "✓" : "✗"} ${name} ${seconds}s`, ...shown].join("\n"),
      );
      resolve(passed);
    });
  });

const named = process.argv.slice(2);
const unknown = named.filter((name) => !isCheck(name));
if (unknown.length > 0) {
  throw new Error(`知らない検査: ${unknown.join(" ")}`);
}
const checks = (named.length > 0 ? named : Object.keys(CHECKS)).filter(isCheck);
const needsBuild = (check: Check) => "needsBuild" in CHECKS[check];
const built = checks.some(needsBuild)
  ? passes("build", BUILD)
  : Promise.resolve(true);

const passed = await Promise.all(
  checks.map(
    async (check) =>
      (!needsBuild(check) || (await built)) &&
      passes(check, CHECKS[check].command),
  ),
);
process.exit(passed.every(Boolean) ? 0 : 1);
