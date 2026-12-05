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
//        request runs against the budget; exit 1 above it; the release
//        pull request and runs that waited for runners are left out (#788)
import { gh } from './already-tested.ts';
import { readBudgets } from './budgets.ts';
import { runCli } from './cli.ts';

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

const minutes = (from: string, until: string): number =>
  (Date.parse(until) - Date.parse(from)) / 60_000;

/** The numbers of one run from its jobs; skipped jobs (no start) count nothing. */
export function runNumbers(jobs: readonly JobTimes[]): RunNumbers | null {
  const done = jobs.filter(
    (
      jobRow,
    ): jobRow is JobTimes & { started_at: string; completed_at: string } =>
      jobRow.started_at !== null &&
      jobRow.completed_at !== null &&
      jobRow.conclusion !== 'skipped',
  );
  if (done.length === 0) return null;
  const starts = done.map((jobRow) => Date.parse(jobRow.started_at));
  const ends = done.map((jobRow) => Date.parse(jobRow.completed_at));
  const slowest = done.reduce((first, second) =>
    minutes(first.started_at, first.completed_at) >=
    minutes(second.started_at, second.completed_at)
      ? first
      : second,
  );
  return {
    wallMinutes: (Math.max(...ends) - Math.min(...starts)) / 60_000,
    waitingMinutes: Math.max(
      ...done.map((jobRow) => minutes(jobRow.created_at, jobRow.started_at)),
    ),
    runnerMinutes: done.reduce(
      (total, jobRow) =>
        total + minutes(jobRow.started_at, jobRow.completed_at),
      0,
    ),
    jobs: done.length,
    slowest: slowest.name,
  };
}

/** The branch of the release pull request: it runs the complete mutation run by design. */
export const RELEASE_BRANCH = 'release/main';

/** A run whose slowest job waited longer for a runner measures the queue, not the work (#788). */
export const QUEUE_MINUTES = 10;

export interface SampleRun {
  branch: string;
  numbers: RunNumbers | null;
}

/**
 * The wall times the budget is judged on (#788): not the release pull
 * request (its complete mutation run is not the pull request CI) and not a
 * run that waited more than QUEUE_MINUTES for a runner (that is the queue,
 * for example behind the 12 shards of a release run). A run with no job
 * counts nothing. The left-out runs are counted so the log says so.
 */
export function measured(runs: readonly SampleRun[]): {
  walls: number[];
  release: number;
  queued: number;
} {
  const walls: number[] = [];
  let release = 0;
  let queued = 0;
  for (const { branch, numbers } of runs) {
    if (numbers === null) continue;
    if (branch === RELEASE_BRANCH) release += 1;
    else if (numbers.waitingMinutes > QUEUE_MINUTES) queued += 1;
    else walls.push(numbers.wallMinutes);
  }
  return { walls, release, queued };
}

/** The median of numbers; NaN for none. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Whether the median wall time of the runs is within the budget; no runs pass nothing to judge. */
export function withinBudget(
  walls: readonly number[],
  budget: number,
): { within: boolean; median: number } {
  const middle = median(walls);
  return { within: Number.isNaN(middle) || middle <= budget, median: middle };
}

const format = (figures: RunNumbers): string =>
  `wall ${figures.wallMinutes.toFixed(1)} min, longest wait for a runner ${figures.waitingMinutes.toFixed(1)} min, ${figures.runnerMinutes.toFixed(1)} runner minutes, ${figures.jobs} jobs, slowest "${figures.slowest}"`;

function numbersOfRun(repo: string, id: number): RunNumbers | null {
  const answer = gh(
    `/repos/${repo}/actions/runs/${id}/jobs?filter=latest&per_page=100`,
  ) as { jobs: JobTimes[] };
  return runNumbers(answer.jobs);
}

function main(): number {
  const [command, argument] = process.argv.slice(2);
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  if (command === 'run' && argument) {
    const numbers = numbersOfRun(repo, Number(argument));
    console.log(numbers ? format(numbers) : 'no job ran');
    return 0;
  }
  if (command === 'check') {
    const runs = (
      gh(
        `/repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=success&per_page=${SAMPLE}`,
      ) as { workflow_runs: { id: number; head_branch: string }[] }
    ).workflow_runs;
    const { walls, release, queued } = measured(
      runs.map((workflowRun) => ({
        branch: workflowRun.head_branch,
        numbers: numbersOfRun(repo, workflowRun.id),
      })),
    );
    const budget = readBudgets().ciTime.prMinutes;
    const { within: within, median: middle } = withinBudget(walls, budget);
    console.log(
      `Median wall time of ${walls.length} of the last ${runs.length} green pull request runs: ${middle.toFixed(1)} min (budget ${budget} min); left out: ${release} release, ${queued} that waited over ${QUEUE_MINUTES} min for a runner.`,
    );
    if (!within)
      console.error(
        '::error::The pull request CI is over its time budget (#655).',
      );
    return within ? 0 : 1;
  }
  console.error('Usage: ci-timing.ts run <run-id> | check');
  return 1;
}

if (import.meta.main) runCli(main);
