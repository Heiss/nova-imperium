// How long the CI of a pull request takes (#655, #610; owner, 2026-12-02):
// measured from the runs of GitHub, so the speed-up is a number and a run
// that grows back is noticed. The numbers of one run:
//   wall      from the start of its first job to the end of its last: the
//             critical path when no job waits for a runner in the middle
//   waiting   the longest time a job waited for a runner (the queue, not the work)
//   minutes   the runner minutes: the sum of the time all jobs ran
//
//   node scripts/ci-timing.ts run <run-id>     the numbers of one run
//   node scripts/ci-timing.ts check            the median of the last pull
//        request runs against the budget; exit 1 above it
import { execFileSync } from 'node:child_process';
import { runCli } from './cli.ts';

/** The budget of a pull request run, in minutes of wall time [V]; the owner raises it, nobody else (#655). */
export const PR_BUDGET_MINUTES = 6;

/** How many of the last green pull request runs the median reads. */
export const SAMPLE = 10;

export interface JobTimes {
  name: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  conclusion: string | null;
}

export interface RunNumbers {
  wallMinutes: number;
  waitingMinutes: number;
  runnerMinutes: number;
  jobs: number;
  slowest: string;
}

const minutes = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / 60_000;

/** The numbers of one run from its jobs; skipped jobs (no start) count nothing. */
export function runNumbers(jobs: readonly JobTimes[]): RunNumbers | null {
  const done = jobs.filter(
    (job): job is JobTimes & { started_at: string; completed_at: string } =>
      job.started_at !== null &&
      job.completed_at !== null &&
      job.conclusion !== 'skipped',
  );
  if (done.length === 0) return null;
  const starts = done.map((job) => Date.parse(job.started_at));
  const ends = done.map((job) => Date.parse(job.completed_at));
  const slowest = done.reduce((a, b) =>
    minutes(a.started_at, a.completed_at) >=
    minutes(b.started_at, b.completed_at)
      ? a
      : b,
  );
  return {
    wallMinutes: (Math.max(...ends) - Math.min(...starts)) / 60_000,
    waitingMinutes: Math.max(
      ...done.map((job) => minutes(job.created_at, job.started_at)),
    ),
    runnerMinutes: done.reduce(
      (sum, job) => sum + minutes(job.started_at, job.completed_at),
      0,
    ),
    jobs: done.length,
    slowest: slowest.name,
  };
}

/** The median of numbers; NaN for none. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whether the median wall time of the runs is within the budget; no runs pass nothing to judge. */
export function withinBudget(
  walls: readonly number[],
  budget = PR_BUDGET_MINUTES,
): { ok: boolean; median: number } {
  const mid = median(walls);
  return { ok: Number.isNaN(mid) || mid <= budget, median: mid };
}

const format = (n: RunNumbers): string =>
  `wall ${n.wallMinutes.toFixed(1)} min, longest wait for a runner ${n.waitingMinutes.toFixed(1)} min, ${n.runnerMinutes.toFixed(1)} runner minutes, ${n.jobs} jobs, slowest "${n.slowest}"`;

const gh = (path: string): unknown =>
  JSON.parse(
    execFileSync('gh', ['api', '--method', 'GET', path], {
      encoding: 'utf8',
      maxBuffer: 64 << 20,
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );

function numbersOfRun(repo: string, id: number): RunNumbers | null {
  const answer = gh(
    `/repos/${repo}/actions/runs/${id}/jobs?filter=latest&per_page=100`,
  ) as { jobs: JobTimes[] };
  return runNumbers(answer.jobs);
}

function main(): number {
  const [command, arg] = process.argv.slice(2);
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  if (command === 'run' && arg) {
    const numbers = numbersOfRun(repo, Number(arg));
    console.log(numbers ? format(numbers) : 'no job ran');
    return 0;
  }
  if (command === 'check') {
    const runs = (
      gh(
        `/repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=success&per_page=${SAMPLE}`,
      ) as { workflow_runs: { id: number }[] }
    ).workflow_runs;
    const walls = runs
      .map((run) => numbersOfRun(repo, run.id))
      .filter((n): n is RunNumbers => n !== null)
      .map((n) => n.wallMinutes);
    const { ok, median: mid } = withinBudget(walls);
    console.log(
      `Median wall time of the last ${walls.length} green pull request runs: ${mid.toFixed(1)} min (budget ${PR_BUDGET_MINUTES} min).`,
    );
    if (!ok)
      console.error(
        '::error::The pull request CI is over its time budget (#655).',
      );
    return ok ? 0 : 1;
  }
  console.error('Usage: ci-timing.ts run <run-id> | check');
  return 1;
}

if (import.meta.main) runCli(main);
