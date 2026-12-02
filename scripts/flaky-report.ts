// A weekly report of the flaky tests (#610; owner, 2026-12-01, report only,
// 2026-12-02): a test is flaky when a job of a CI run failed on it in an
// attempt and the same run succeeded in a later attempt, with no change of
// the code in between (a re-run keeps the commit). The script reads the run
// history and the logs of the failed attempts and writes one table: the test
// file, how many runs it failed and passed again in, and the runs. It changes
// nothing: it prints the table (the job summary) and opens or updates one
// issue; each flaky test is then fixed with a deterministic test first (rule
// of 2026-12-01).
//
//   node scripts/flaky-report.ts           reads the last runs, prints the table
//   node scripts/flaky-report.ts issue     and opens or updates the issue
import { execFileSync } from 'node:child_process';
import { runCli } from './cli.ts';
import { type Api, failedTests, githubApi } from './night-culprit.ts';

/** The marker of the issue, so the report updates its issue. */
export const MARKER = '<!-- flaky-report -->';

/** How many of the last runs of ci.yml are read. */
export const RUNS = 100;

export interface Flake {
  file: string;
  runs: number[];
}

/** A run that was attempted again and then succeeded, with the failed jobs of its earlier attempts. */
export interface Retried {
  workflowRun: number;
  failedJobs: { jobRow: number; logText: string }[];
}

/** The files of the failed tests of the retried runs, with the runs they failed and passed again in. */
export function flakes(retried: readonly Retried[]): Flake[] {
  const byFile = new Map<string, Set<number>>();
  for (const workflowRun of retried)
    for (const { logText: logText } of workflowRun.failedJobs) {
      const { unit, browser } = failedTests(logText);
      for (const file of [...unit, ...browser])
        (byFile.get(file) ?? byFile.set(file, new Set()).get(file)!).add(
          workflowRun.workflowRun,
        );
    }
  return [...byFile]
    .map(([file, runs]) => ({
      file,
      runs: [...runs].sort((first, second) => first - second),
    }))
    .sort(
      (first, second) =>
        second.runs.length - first.runs.length ||
        first.file.localeCompare(second.file),
    );
}

/** The table and the text of the issue. */
export function reportText(found: readonly Flake[], repo: string): string {
  const head = [
    MARKER,
    `Flaky tests of the last ${RUNS} runs of ci.yml: a run failed on the test in an earlier attempt and succeeded in a later one, on the same commit.`,
    '',
  ];
  if (found.length === 0)
    return [...head, 'No flaky test found in these runs.'].join('\n');
  return [
    ...head,
    '| Test file | Runs | Runs (attempted again) |',
    '|---|---|---|',
    ...found.map(
      (flake) =>
        `| ${flake.file} | ${flake.runs.length} | ${flake.runs
          .map(
            (workflowRun) =>
              `[${workflowRun}](https://github.com/${repo}/actions/runs/${workflowRun})`,
          )
          .join(', ')} |`,
    ),
    '',
    'Each is fixed with a deterministic test first (rule of 2026-12-01). This report is written by `scripts/flaky-report.ts` and changes nothing else.',
  ].join('\n');
}

const json = <T>(text: string): T => JSON.parse(text) as T;

/** The runs that needed an attempt more and then succeeded, with the failed jobs of their earlier attempts. */
export function retriedRuns(apiCall: Api, repo: string): Retried[] {
  const runs = json<{
    workflow_runs: {
      id: number;
      run_attempt: number;
      conclusion: string | null;
    }[];
  }>(
    apiCall(
      `/repos/${repo}/actions/workflows/ci.yml/runs?status=completed&per_page=${RUNS}`,
    ),
  ).workflow_runs.filter(
    (workflowRun) =>
      workflowRun.run_attempt > 1 && workflowRun.conclusion === 'success',
  );
  return runs.map((workflowRun) => {
    const failedJobs: Retried['failedJobs'] = [];
    for (let attempt = 1; attempt < workflowRun.run_attempt; attempt++) {
      const jobs = json<{ jobs: { id: number; conclusion: string | null }[] }>(
        apiCall(
          `/repos/${repo}/actions/runs/${workflowRun.id}/attempts/${attempt}/jobs?per_page=100`,
        ),
      ).jobs.filter((jobRow) => jobRow.conclusion === 'failure');
      for (const jobRow of jobs)
        failedJobs.push({
          jobRow: jobRow.id,
          logText: apiCall(`/repos/${repo}/actions/jobs/${jobRow.id}/logs`),
        });
    }
    return { workflowRun: workflowRun.id, failedJobs };
  });
}

/** Opens the issue of the report, or replaces the text of the open one. */
function publish(apiCall: Api, repo: string, text: string): void {
  const title = 'Flaky tests of the last runs';
  const open = json<{ number: number; body?: string }[]>(
    apiCall(`/repos/${repo}/issues?state=open&per_page=100`),
  ).find((issue) => issue.body?.includes(MARKER));
  const method = open ? 'PATCH' : 'POST';
  const path = open
    ? `/repos/${repo}/issues/${open.number}`
    : `/repos/${repo}/issues`;
  execFileSync(
    'gh',
    [
      'api',
      '--method',
      method,
      path,
      '-f',
      `title=${title}`,
      '-f',
      `body=${text}`,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

function main(): number {
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  const text = reportText(flakes(retriedRuns(githubApi, repo)), repo);
  console.log(text);
  if (process.argv[2] === 'issue') publish(githubApi, repo, text);
  return 0;
}

if (import.meta.main) runCli(main);
