import { execFile } from "node:child_process";
import { promisify } from "node:util";

type Step = { name: string; started_at: string; completed_at: string };
type Job = Step & { created_at: string; conclusion: string; steps: Step[] };
type Attempt = {
  run_started_at: string;
  run_attempt: number;
  conclusion: string;
};

const run = promisify(execFile);
const [repo = "", ...runIds] = process.argv.slice(2);

const api = async (path: string) =>
  JSON.parse(
    (
      await run("gh", ["api", `repos/${repo}/actions/runs/${path}`], {
        maxBuffer: 1e8,
      })
    ).stdout,
  );

const seconds = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 1000;

const percentile = (values: readonly number[], p: number) => {
  const sorted = values.toSorted((a, b) => a - b);
  const at = ((sorted.length - 1) * p) / 100;
  const low = sorted[Math.floor(at)] ?? Number.NaN;
  const high = sorted[Math.ceil(at)] ?? low;
  return low + (high - low) * (at - Math.floor(at));
};

const summary = (values: readonly number[]) =>
  [50, 90, 99, 100]
    .map((p) => `p${p} ${percentile(values, p).toFixed(0).padStart(3)}`)
    .join("  ");

const attemptOf = async (runId: string, attempt: number) => {
  const path = `${runId}/attempts/${attempt}`;
  const summary: Attempt = await api(path);
  const { jobs }: { jobs: Job[] } = await api(`${path}/jobs`);
  return { runId, ...summary, jobs };
};

const attempts = (
  await Promise.all(
    runIds.map(async (runId) => {
      const { run_attempt }: Attempt = await api(runId);
      return Promise.all(
        Array.from({ length: run_attempt }, (_, index) =>
          attemptOf(runId, index + 1),
        ),
      );
    }),
  )
)
  .flat()
  .filter(
    ({ conclusion }) => conclusion === "success" || conclusion === "failure",
  );

const waits = attempts.map(({ run_started_at, jobs }) =>
  Math.max(
    ...jobs.map(({ completed_at }) => seconds(run_started_at, completed_at)),
  ),
);
const failed = attempts.filter(({ conclusion }) => conclusion === "failure");
console.log(`runs ${attempts.length}  failed ${failed.length}`);
console.log(`wait     ${summary(waits)}`);
console.log(`all      ${waits.join(" ")}`);

const byJob = Map.groupBy(
  attempts.flatMap(({ run_started_at, jobs }) =>
    jobs.map((job) => ({
      name: job.name,
      queue: seconds(run_started_at, job.started_at),
      work: seconds(job.started_at, job.completed_at),
      steps: job.steps,
    })),
  ),
  ({ name }) => name,
);
for (const [name, jobs] of byJob) {
  console.log(`\n${name}`);
  console.log(`  queue  ${summary(jobs.map(({ queue }) => queue))}`);
  console.log(`  job    ${summary(jobs.map(({ work }) => work))}`);
  const steps = Map.groupBy(
    jobs.flatMap(({ steps }) => steps),
    (step) => step.name,
  );
  for (const [step, taken] of steps) {
    const times = taken.map((one) => seconds(one.started_at, one.completed_at));
    if (percentile(times, 99) >= 1) {
      console.log(`    ${summary(times)}  ${step}`);
    }
  }
}

console.log("\nslowest");
for (const { runId, run_attempt, wait } of attempts
  .map((attempt, index) => ({ ...attempt, wait: waits[index] ?? 0 }))
  .toSorted((a, b) => b.wait - a.wait)
  .slice(0, 5)) {
  console.log(`  ${wait.toFixed(0)}s  run ${runId} attempt ${run_attempt}`);
}
for (const { runId, run_attempt } of failed) {
  console.log(`failed  run ${runId} attempt ${run_attempt}`);
}
