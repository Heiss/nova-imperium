// The search for the pull request that broke a night run (#655; owner,
// 2026-12-02): when the night run on main is red, the merges since the last
// green night run are halved until the first commit that fails the tests
// that failed is found, and one issue names the pull request. The search only
// reads and reports: it opens or updates one issue and never pushes, reverts,
// quarantines or re-runs anything in the repository [V].
//
//   node scripts/night-culprit.ts plan <run-id>      reads the red run, writes
//        { good, bad, commits, unit, e2e } as JSON on stdout
//   node scripts/night-culprit.ts bisect <plan.json> tests the commits (in the
//        checkout at the current directory) and writes the result as JSON
//   node scripts/night-culprit.ts issue <result.json> opens or updates the issue
//
// The tests that failed are read from the log of the red jobs: the files of
// the failed unit tests and of the failed E2E specs. Only these run at each
// step, so a search takes about log2(commits of the day) short runs.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runCli } from './cli.ts';

/** The marker of the issue, so a search updates its issue instead of opening another. */
export const MARKER = '<!-- night-culprit -->';

/** The file of a token that starts with the folder and holds the suffix (a spec with its line and column), or undefined. */
function fileOf(
  token: string,
  folder: string,
  suffix: string,
): string | undefined {
  if (!token.startsWith(folder)) return undefined;
  const finish = token.indexOf(suffix);
  return finish < 0 ? undefined : token.slice(0, finish + suffix.length);
}

/** Whether a line of the list reporter starts a failure: „1) [desktop] › e2e/…“. */
function startsFailure(words: readonly string[]): boolean {
  const [number, project] = words;
  return (
    number !== undefined &&
    number.endsWith(')') &&
    /^\d+$/.test(number.slice(0, -1)) &&
    project?.startsWith('[') === true
  );
}

/**
 * The files of the failed tests in the log of a job, read word by word: a
 * line "FAIL <file> > ..." of Vitest, a line "1) [desktop] › <spec>:12:5"
 * of Playwright (no regular expression over the log, which is long).
 */
export function failedTests(logText: string): {
  unit: string[];
  browser: string[];
} {
  const unit = new Set<string>();
  const browser = new Set<string>();
  for (const line of logText.split('\n')) {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'FAIL') {
      const file = words
        .slice(1)
        .map((word) => fileOf(word, 'src/', '.test.ts'))
        .find((found) => found !== undefined);
      if (file) unit.add(file);
    } else if (startsFailure(words)) {
      const file = words
        .map((word) => fileOf(word, 'e2e/', '.spec.ts'))
        .find((found) => found !== undefined);
      if (file) browser.add(file);
    }
  }
  return { unit: [...unit].sort(), browser: [...browser].sort() };
}

/** What a step of the search found. */
export interface Step {
  commit: string;
  failing: boolean;
}

/**
 * The first bad commit of <commits> (oldest first) when the commit before
 * the first is good and the last is bad: halves the range, a commit is tested
 * once. Null when the last one tests good (a flaky night) or there are none.
 */
export function bisect(
  commits: readonly string[],
  isBad: (commit: string) => boolean,
): { culprit: string | null; steps: Step[] } {
  const steps: Step[] = [];
  const test = (commit: string): boolean => {
    const failing = isBad(commit);
    steps.push({ commit, failing: failing });
    return failing;
  };
  const last = commits.at(-1);
  if (last === undefined || !test(last)) return { culprit: null, steps };
  let lowest = 0;
  let high = commits.length - 1;
  // Invariant: commits[high] is bad, everything before commits[low] is good.
  while (lowest < high) {
    const middle = Math.floor((lowest + high) / 2);
    if (test(commits[middle]!)) high = middle;
    else lowest = middle + 1;
  }
  return { culprit: commits[high]!, steps };
}

export interface Plan {
  good: string;
  failing: string;
  commits: string[];
  unit: string[];
  browser: string[];
  workflowRun: string;
}

export interface Result {
  plan: Plan;
  culprit: string | null;
  steps: Step[];
  /** The pull request of the culprit, when GitHub names one. */
  pull: { number: number; title: string; address: string } | null;
}

/** The text of the issue. */
export function issueText(result: Result): { title: string; body: string } {
  const { plan, culprit, pull, steps } = result;
  const short = (revision: string): string => revision.slice(0, 10);
  const what = [
    ...plan.unit.map((item) => `unit: ${item}`),
    ...plan.browser.map((item) => `E2E: ${item}`),
  ];
  const lines = [
    MARKER,
    `The night run ${plan.workflowRun} on main is red. Last green night run: ${short(plan.good)}; red: ${short(plan.failing)}; ${plan.commits.length} merge(s) in between.`,
    '',
    what.length > 0
      ? `Failed tests, run at each step:\n${what.map((item) => `* ${item}`).join('\n')}`
      : 'No failed test could be read from the log; the search did not run.',
    '',
  ];
  if (culprit === null)
    lines.push(
      steps.length > 0
        ? `The last commit ${short(plan.failing)} passed the failed tests when run again: a flaky test or a night-only cause. No culprit.`
        : 'No culprit found.',
    );
  else
    lines.push(
      `First failing commit: ${short(culprit)}${pull ? `, pull request #${pull.number} „${pull.title}“ (${pull.address})` : ' (no pull request found for it)'}.`,
      '',
      'Steps (oldest side good):',
      ...steps.map(
        (entry) =>
          `* ${short(entry.commit)}: ${entry.failing ? 'fails' : 'passes'}`,
      ),
    );
  lines.push(
    '',
    'The release loop fixes this first in the morning (nightly failures first). This issue is written by `scripts/night-culprit.ts`; it changes nothing in the repository.',
  );
  return {
    title: pull
      ? `Night run red: #${pull.number} ${pull.title}`
      : `Night run red on ${short(plan.failing)}`,
    body: lines.join('\n'),
  };
}

export type Api = (path: string, ...extra: string[]) => string;

/** The REST API through gh (GH_TOKEN). */
export const githubApi: Api = (path, ...extra) =>
  execFileSync('gh', ['api', '--method', 'GET', path, ...extra], {
    encoding: 'utf8',
    maxBuffer: 256 << 20,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

const json = <T>(text: string): T => JSON.parse(text) as T;

/** Reads the red run: the commits since the last green night run and the failed tests. */
export function plan(apiCall: Api, repo: string, runId: string): Plan {
  const workflowRun = json<{
    id: number;
    name: string;
    head_sha: string;
    html_url: string;
    created_at: string;
    workflow_id: number;
  }>(apiCall(`/repos/${repo}/actions/runs/${runId}`));
  const green = json<{
    workflow_runs: { head_sha: string; created_at: string }[];
  }>(
    apiCall(
      `/repos/${repo}/actions/workflows/${workflowRun.workflow_id}/runs?event=schedule&branch=main&status=success&per_page=30`,
    ),
  ).workflow_runs.find((answer) => answer.created_at < workflowRun.created_at);
  if (!green) throw new Error('No green night run before the red one.');
  const between = json<{ commits: { sha: string }[] }>(
    apiCall(
      `/repos/${repo}/compare/${green.head_sha}...${workflowRun.head_sha}`,
    ),
  ).commits.map((entry) => entry.sha);
  const jobs = json<{
    jobs: { id: number; conclusion: string | null }[];
  }>(
    apiCall(`/repos/${repo}/actions/runs/${runId}/jobs?per_page=100`),
  ).jobs.filter((jobRow) => jobRow.conclusion === 'failure');
  const unit = new Set<string>();
  const browser = new Set<string>();
  for (const jobRow of jobs) {
    const found = failedTests(
      apiCall(`/repos/${repo}/actions/jobs/${jobRow.id}/logs`),
    );
    found.unit.forEach((item) => unit.add(item));
    found.browser.forEach((item) => browser.add(item));
  }
  return {
    good: green.head_sha,
    failing: workflowRun.head_sha,
    commits: between,
    unit: [...unit].sort(),
    browser: [...browser].sort(),
    workflowRun: workflowRun.html_url,
  };
}

const shell = (command: string, args: string[]): boolean =>
  spawnSync(command, args, { stdio: 'inherit' }).status === 0;

/** Whether the failed tests fail at the commit (the checkout is moved there). */
function failsAt(commit: string, found: Plan): boolean {
  if (!shell('git', ['checkout', '--quiet', '--detach', commit])) return true;
  if (!shell('pnpm', ['install', '--frozen-lockfile'])) return true;
  if (
    found.unit.length > 0 &&
    !shell('pnpm', ['exec', 'vitest', 'run', ...found.unit])
  )
    return true;
  if (found.browser.length > 0) {
    if (!shell('pnpm', ['build'])) return true;
    if (!shell('pnpm', ['exec', 'playwright', 'test', ...found.browser]))
      return true;
  }
  return false;
}

function pullOf(apiCall: Api, repo: string, revision: string): Result['pull'] {
  try {
    const pulls = json<{ number: number; title: string; html_url: string }[]>(
      apiCall(`/repos/${repo}/commits/${revision}/pulls`),
    );
    const first = pulls[0];
    return first
      ? { number: first.number, title: first.title, address: first.html_url }
      : null;
  } catch {
    return null;
  }
}

/** Opens the issue of the search, or adds the result to the one that is open. */
function publish(apiCall: Api, repo: string, result: Result): void {
  const { title, body } = issueText(result);
  const open = json<{ number: number; body?: string }[]>(
    apiCall(`/repos/${repo}/issues?state=open&per_page=100`),
  ).find((issue) => issue.body?.includes(MARKER));
  const args = (fields: Record<string, string>): string[] =>
    Object.entries(fields).flatMap(([k, value]) => ['-f', `${k}=${value}`]);
  if (open)
    execFileSync(
      'gh',
      [
        'api',
        '--method',
        'PATCH',
        `/repos/${repo}/issues/${open.number}`,
        ...args({ title, body }),
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
  else
    execFileSync(
      'gh',
      [
        'api',
        '--method',
        'POST',
        `/repos/${repo}/issues`,
        ...args({ title, body }),
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
}

function main(): number {
  const [command, argument] = process.argv.slice(2);
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  if (command === 'plan' && argument) {
    console.log(JSON.stringify(plan(githubApi, repo, argument)));
    return 0;
  }
  if (command === 'bisect' && argument) {
    const found = json<Plan>(readFileSync(argument, 'utf8'));
    const { culprit, steps } =
      found.unit.length + found.browser.length === 0
        ? { culprit: null, steps: [] }
        : bisect(found.commits, (commit) => failsAt(commit, found));
    const result: Result = {
      plan: found,
      culprit,
      steps,
      pull: culprit ? pullOf(githubApi, repo, culprit) : null,
    };
    console.log(JSON.stringify(result));
    return 0;
  }
  if (command === 'issue' && argument) {
    publish(githubApi, repo, json<Result>(readFileSync(argument, 'utf8')));
    return 0;
  }
  console.error(
    'Usage: night-culprit.ts plan <run-id> | bisect <plan.json> | issue <result.json>',
  );
  return 1;
}

if (import.meta.main) runCli(main);
