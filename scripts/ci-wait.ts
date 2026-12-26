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
const [repo, ...runIds] = process.argv.slice(2);
if (repo === undefined || runIds.length === 0) {
  throw new Error("usage: bun scripts/ci-wait.ts <owner/repo> <run の id>…");
}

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

const REQUESTS_AT_ONCE = 10;
const JOB_TIME_LIMIT_SECONDS = 300;

const inBatches = async <T, R>(
  items: readonly T[],
  read: (item: T) => Promise<R>,
) => {
  const results: R[] = [];
  for (let at = 0; at < items.length; at += REQUESTS_AT_ONCE) {
    const batch = items.slice(at, at + REQUESTS_AT_ONCE);
    results.push(...(await Promise.all(batch.map(read))));
  }
  return results;
};

const runs = await inBatches(runIds, async (runId) => {
  const { run_attempt }: Attempt = await api(runId);
  return { runId, run_attempt };
});
const everyAttempt = await inBatches(
  runs.flatMap(({ runId, run_attempt }) =>
    Array.from({ length: run_attempt }, (_, index) => ({
      runId,
      attempt: index + 1,
    })),
  ),
  ({ runId, attempt }) => attemptOf(runId, attempt),
);

type MeasuredAttempt = (typeof everyAttempt)[number];

const reachedTimeLimit = ({ jobs }: MeasuredAttempt) =>
  jobs.some(
    ({ started_at, completed_at }) =>
      seconds(started_at, completed_at) >= JOB_TIME_LIMIT_SECONDS,
  );
const reranOnlyFailedJobs = ({ run_started_at, jobs }: MeasuredAttempt) =>
  jobs.some(({ started_at }) => seconds(run_started_at, started_at) < 0);
const isMeasurable = (attempt: MeasuredAttempt) =>
  !reranOnlyFailedJobs(attempt) &&
  (["success", "failure"].includes(attempt.conclusion) ||
    reachedTimeLimit(attempt));

const attempts = everyAttempt.filter(isMeasurable);
for (const attempt of everyAttempt.filter((one) => !isMeasurable(one))) {
  console.log(
    `数えない  run ${attempt.runId} attempt ${attempt.run_attempt} (${attempt.conclusion})`,
  );
}

const waits = attempts.map(({ run_started_at, jobs }) =>
  Math.max(
    ...jobs.map(({ completed_at }) => seconds(run_started_at, completed_at)),
  ),
);
const failed = attempts.filter(({ conclusion }) => conclusion !== "success");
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
