import { spawn } from "node:child_process";

const CHECKS = {
  audit: "bun run audit:high",
  lint: "bun run lint",
  typecheck: "bun run typecheck",
  bundle: "bash scripts/build-bundle.sh production",
  unit: "node_modules/.bin/vitest run -c poc/vitest.config.ts",
  e2e: "bun poc/e2e.ts",
} as const;

const KEPT = /^\s*(TIME|Tests|Duration|\d+ (passed|flaky))\b/;

type Check = keyof typeof CHECKS;

const isCheck = (name: string): name is Check => Object.hasOwn(CHECKS, name);

const run = (check: Check) =>
  new Promise<boolean>((resolve) => {
    const started = performance.now();
    const output: Buffer[] = [];
    const child = spawn("bash", ["-c", CHECKS[check]], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk: Buffer) => output.push(chunk));
    }
    child.on("close", (code) => {
      const passed = code === 0;
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`${passed ? "✓" : "✗"} ${check} ${seconds}s`);
      const text = Buffer.concat(output).toString();
      console.log(
        passed && !text.includes(" flaky")
          ? text
              .split("\n")
              .filter((line) => KEPT.test(line))
              .join("\n")
          : text,
      );
      resolve(passed);
    });
  });

const named = process.argv.slice(2);
const unknown = named.filter((name) => !isCheck(name));
if (unknown.length > 0) {
  throw new Error(`知らない検査: ${unknown.join(" ")}`);
}
const checks =
  named.length > 0
    ? named.filter(isCheck)
    : Object.keys(CHECKS).filter(isCheck);
const passed = await Promise.all(checks.map(run));
process.exit(passed.every(Boolean) ? 0 : 1);
