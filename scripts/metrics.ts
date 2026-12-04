// The DORA and loop metrics with the merge conflicts of the last pull
// requests (#612; owner, 2026-12-04: "how many merge conflicts do the last 50
// pull requests have, and are we on a good way to bring them to a minimum").
// It reads GitHub (REST through `gh api` only) and the git history of the
// checkout, changes nothing on GitHub and prints one report.
//
//   pnpm metrics                    Markdown for reading
//   pnpm metrics --json             the numbers
//   pnpm metrics issue              also opens or updates the issue of the weekly report
//   pnpm metrics --pulls 50 --weeks 8
//
// A conflict is counted where it is visible in git: a merge of `main` into the
// branch of a pull request whose two parents do not merge cleanly
// (`git merge-tree`). The script fetches the heads of the pull requests
// (`refs/pull/<n>/head`) into `refs/metrics/`. A branch that was rebased
// instead shows no conflict; the report counts those branches apart.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { ghApi, inParallel, repoOf, type RestApi } from './loop-github.ts';
import {
  conflictReport,
  type ConflictReport,
  doraReport,
  type DoraReport,
  ownCommits,
  renderReport,
  type CiRun,
  type FailureSign,
  type MergedPull,
  type PullCommit,
  type Release,
} from './metrics-model.ts';

const execFileAsync = promisify(execFile);

const gitText = async (...args: string[]): Promise<string> =>
  (
    await execFileAsync('git', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  ).stdout.trim();

/** Git, with its exit code instead of an error. */
async function gitStatus(
  ...args: string[]
): Promise<{ code: number; stdout: string }> {
  try {
    return { code: 0, stdout: await gitText(...args) };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string };
    return {
      code: typeof failed.code === 'number' ? failed.code : 2,
      stdout: (failed.stdout ?? '').trim(),
    };
  }
}

interface PullRecord {
  number: number;
  title: string;
  user: { login: string } | null;
  base: Record<string, string>;
  created_at: string;
  merged_at: string | null;
  merge_commit_sha: string | null;
}

/** The merged pull requests, newest merge first, until `enough` of them or `since`. */
async function mergedPulls(
  github: RestApi,
  repo: string,
  enough: number,
  since: number,
): Promise<PullRecord[]> {
  const found: PullRecord[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = (await github(
      `repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`,
    )) as PullRecord[];
    found.push(
      ...batch.filter((pull) => pull.merged_at && pull.merge_commit_sha),
    );
    const merged = found.filter((pull) => baseOf(pull) === 'main');
    const oldest = Math.min(
      ...batch.map((pull) => Date.parse(pull.merged_at ?? pull.created_at)),
    );
    if (batch.length < 100 || (merged.length >= enough && oldest < since))
      break;
  }
  return found.sort(
    (first, second) =>
      Date.parse(second.merged_at!) - Date.parse(first.merged_at!),
  );
}

// The names the GitHub API fixes and the rule of four characters refuses.
const BRANCH_KEY = 'ref';
const HASH_KEY = 'sha';
const RUN_KEY = 'id';

/** The base branch of a pull request. */
const baseOf = (record: PullRecord): string => record.base[BRANCH_KEY]!;

const refOf = (number: number): string => `refs/metrics/pull/${number}`;

interface CommitRecord extends Record<string, unknown> {
  commit: { author: { date: string } | null };
  parents: Record<string, string>[];
}

/** The commits GitHub lists for a pull request (at most 250) and its force pushes. */
async function historyOf(
  github: RestApi,
  repo: string,
  record: PullRecord,
  deep: boolean,
): Promise<{ commits: PullCommit[]; forcePushes: number }> {
  const commits: PullCommit[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = (await github(
      `repos/${repo}/pulls/${record.number}/commits?per_page=100&page=${page}`,
    )) as CommitRecord[];
    commits.push(
      ...batch.map((entry) => ({
        hash: entry[HASH_KEY] as string,
        authoredAt: entry.commit.author?.date ?? record.created_at,
        parents: entry.parents.map((parent) => parent[HASH_KEY]!),
      })),
    );
    if (batch.length < 100) break;
  }
  // Only the pull requests of the conflict report need their timeline.
  const events = deep
    ? ((await github(
        `repos/${repo}/issues/${record.number}/timeline?per_page=100`,
      )) as { event?: string }[])
    : [];
  return {
    commits,
    forcePushes: events.filter(
      (event) => event.event === 'head_ref_force_pushed',
    ).length,
  };
}

/** The files of each merge commit whose parents do not merge cleanly. */
async function conflictsOf(
  commits: readonly PullCommit[],
): Promise<string[][]> {
  const conflicts: string[][] = [];
  for (const commit of commits) {
    if (commit.parents.length !== 2) continue;
    const merged = await gitStatus(
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      commit.parents[0]!,
      commit.parents[1]!,
    );
    if (merged.code === 1)
      conflicts.push([
        ...new Set(merged.stdout.split('\n').slice(1).filter(Boolean)),
      ]);
  }
  return conflicts;
}

/** The release tags (CalVer, `YY.M.MICRO`) with the time they were created. */
async function releaseTags(): Promise<Release[]> {
  return (
    await gitText(
      'tag',
      '--list',
      '--format=%(refname:short) %(creatordate:iso-strict)',
    )
  )
    .split('\n')
    .map((line) => line.split(' '))
    .filter(([version]) => /^\d+\.\d+\.\d+$/.test(version ?? ''))
    .map(([version, when]) => ({
      version: version!,
      when: new Date(when!).toISOString(),
    }))
    .sort((first, second) => Date.parse(first.when) - Date.parse(second.when));
}

/** The first release (in time) whose tag contains each merge commit. */
async function releasesOf(
  pulls: readonly MergedPull[],
  releases: readonly Release[],
): Promise<Map<number, Release>> {
  const found = new Map<number, Release>();
  await inParallel(pulls, async (pull) => {
    for (const release of releases) {
      if (Date.parse(release.when) < Date.parse(pull.mergedAt)) continue;
      const contains = await gitStatus(
        'merge-base',
        '--is-ancestor',
        pull.mergeSha,
        release.version,
      );
      if (contains.code === 0) {
        found.set(pull.number, release);
        return;
      }
    }
  });
  return found;
}

async function failureSigns(
  github: RestApi,
  repo: string,
  base: string,
  since: string,
): Promise<FailureSign[]> {
  const reverts = (
    await gitText('log', base, `--since=${since}`, '--format=%h%x09%aI%x09%s')
  )
    .split('\n')
    .map((line) => line.split('\t'))
    .filter(([, , subject]) => /^revert\b/i.test(subject ?? ''))
    .map(([hash, when, subject]): FailureSign => ({
      kind: 'revert',
      label: hash!,
      when: when!,
      text: subject!,
    }));
  const issues = (await github(
    `repos/${repo}/issues?labels=bug&state=all&since=${since}&per_page=100`,
  )) as {
    number: number;
    title: string;
    body: string | null;
    created_at: string;
    pull_request?: unknown;
  }[];
  const bugs = issues
    .filter((issue) => !issue.pull_request)
    .map((issue): FailureSign => ({
      kind: 'bug',
      label: String(issue.number),
      when: issue.created_at,
      text: `${issue.title}\n${issue.body ?? ''}`,
    }));
  return [...reverts, ...bugs];
}

async function ciRuns(
  github: RestApi,
  repo: string,
  since: string,
): Promise<CiRun[]> {
  const runs: CiRun[] = [];
  for (let page = 1; page <= 10; page++) {
    const answer = (await github(
      `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&created=>=${since.slice(0, 10)}&per_page=100&page=${page}`,
    )) as {
      workflow_runs: (Record<string, unknown> & {
        created_at: string;
        updated_at: string;
        conclusion: string | null;
      })[];
    };
    runs.push(
      ...answer.workflow_runs.map((entry) => ({
        runId: entry[RUN_KEY] as number,
        createdAt: entry.created_at,
        updatedAt: entry.updated_at,
        conclusion: entry.conclusion ?? '',
      })),
    );
    if (answer.workflow_runs.length < 100) break;
  }
  return runs;
}

/** The value of `--name <value>`, or the fallback. */
export function option(
  args: readonly string[],
  name: string,
  fallback: number,
): number {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`--${name} needs a whole number above 0`);
  return value;
}

/** The pull requests of the report: their commits, merges of `main`, conflicts and force pushes. */
async function pullsOf(
  repo: string,
  wanted: readonly PullRecord[],
  deep: ReadonlySet<number>,
): Promise<MergedPull[]> {
  const histories = await inParallel(wanted, (record) =>
    historyOf(ghApi, repo, record, deep.has(record.number)),
  );
  const mine = ownCommits(
    wanted.map((record, index) => ({
      number: record.number,
      mergedAt: record.merged_at!,
      commits: histories[index]!.commits,
    })),
  );
  return inParallel(wanted, async (record, index): Promise<MergedPull> => {
    const commits = mine.get(record.number) ?? [];
    const authored = commits
      .map((commit) => new Date(commit.authoredAt).toISOString())
      .sort();
    return {
      ...summaryOf(record),
      firstCommitAt:
        authored[0] && authored[0] < record.created_at
          ? authored[0]
          : record.created_at,
      syncs: commits.filter((commit) => commit.parents.length === 2).length,
      conflicts: deep.has(record.number) ? await conflictsOf(commits) : [],
      forcePushes: histories[index]!.forcePushes,
    };
  });
}

/** The fields of a pull request that need no history. */
const summaryOf = (record: PullRecord) => ({
  number: record.number,
  title: record.title,
  author: record.user?.login ?? '',
  base: baseOf(record),
  createdAt: record.created_at,
  mergedAt: record.merged_at!,
  mergeSha: record.merge_commit_sha!,
});

/** Fetches `main` and the heads of the pull requests into `refs/metrics/`. */
async function fetchHeads(wanted: readonly PullRecord[]): Promise<void> {
  await gitText(
    'fetch',
    '--quiet',
    '--tags',
    'origin',
    '+refs/heads/main:refs/metrics/main',
  );
  for (let start = 0; start < wanted.length; start += 50)
    await gitStatus(
      'fetch',
      '--quiet',
      'origin',
      ...wanted
        .slice(start, start + 50)
        .map(
          (record) =>
            `+refs/pull/${record.number}/head:${refOf(record.number)}`,
        ),
    );
}

/** The pull requests the report reads: the last `count` into `main` and all of the window. */
async function recordsOf(
  repo: string,
  count: number,
  since: string,
): Promise<{
  records: PullRecord[];
  recent: PullRecord[];
  windowed: PullRecord[];
  wanted: PullRecord[];
}> {
  const records = await mergedPulls(ghApi, repo, count, Date.parse(since));
  const intoMain = records.filter((record) => baseOf(record) === 'main');
  const recent = intoMain.slice(0, count);
  const windowed = intoMain.filter((record) => record.merged_at! > since);
  const wanted = [
    ...new Map(
      [...recent, ...windowed].map((record) => [record.number, record]),
    ).values(),
  ];
  return { records, recent, windowed, wanted };
}

/** The pull requests into a hotfix branch merged in the window. */
const hotfixesOf = (
  records: readonly PullRecord[],
  since: string,
): MergedPull[] =>
  records
    .filter(
      (record) =>
        baseOf(record).startsWith('hotfix/') && record.merged_at! > since,
    )
    .map((record): MergedPull => ({
      ...summaryOf(record),
      firstCommitAt: record.created_at,
      syncs: 0,
      conflicts: [],
      forcePushes: 0,
    }));

/** `owner/name` of the repository: the environment of the CI, else the remote of the checkout. */
const repoName = (): string =>
  process.env.GITHUB_REPOSITORY ??
  repoOf(
    execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
    }).trim(),
  );

/** What the DORA metrics read besides the pull requests: the releases, the signs of a failure, the CI runs. */
async function deliveryOf(
  repo: string,
  pulls: readonly MergedPull[],
  since: string,
) {
  const releases = await releaseTags();
  const released = await releasesOf(pulls, releases);
  const [signs, runs] = await Promise.all([
    failureSigns(ghApi, repo, 'refs/metrics/main', since),
    ciRuns(ghApi, repo, since),
  ]);
  return { releases, released, signs, runs };
}

/** The start of a window of `weeks` weeks that ends today. */
const sinceOf = (today: Date, weeks: number): string =>
  new Date(today.getTime() - weeks * 7 * 86_400_000).toISOString();

/** The marker of the issue, so the weekly report updates its issue. */
export const MARKER = '<!-- metrics-report -->';

/** Opens the issue of the report, or replaces the text of the open one. */
async function publish(repo: string, text: string): Promise<void> {
  const issues = (await ghApi(
    `repos/${repo}/issues?state=open&per_page=100`,
  )) as { number: number; body?: string }[];
  const open = issues.find((issue) => issue.body?.includes(MARKER));
  await execFileAsync('gh', [
    'api',
    '--method',
    open ? 'PATCH' : 'POST',
    open ? `repos/${repo}/issues/${open.number}` : `repos/${repo}/issues`,
    '-f',
    'title=Delivery metrics: DORA and merge conflicts of the last pull requests',
    '-f',
    `body=${MARKER}\n${text}`,
  ]);
}

/** Prints the report (or the numbers) and, for `issue`, publishes it. */
async function output(
  args: readonly string[],
  repo: string,
  conflicts: ConflictReport,
  dora: DoraReport,
): Promise<number> {
  const text = renderReport(conflicts, dora, repo);
  process.stdout.write(
    args.includes('--json')
      ? `${JSON.stringify({ repo, conflicts, dora }, null, 2)}\n`
      : text,
  );
  if (args.includes('issue')) await publish(repo, text);
  return 0;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const weeks = option(args, 'weeks', 8);
  const repo = repoName();
  const today = new Date();
  const since = sinceOf(today, weeks);
  const note = (text: string): void =>
    args.includes('--quiet') ? undefined : console.error(text);

  note('Reading the merged pull requests …');
  const { records, recent, windowed, wanted } = await recordsOf(
    repo,
    option(args, 'pulls', 50),
    since,
  );
  note(`Fetching main, the tags and ${wanted.length} pull request heads …`);
  await fetchHeads(wanted);
  note('Looking for conflicts and reading the history …');
  const pulls = await pullsOf(
    repo,
    wanted,
    new Set(recent.map((record) => record.number)),
  );
  const byNumber = new Map(pulls.map((pull) => [pull.number, pull]));
  const windowedPulls = windowed.map((record) => byNumber.get(record.number)!);
  const { releases, released, signs, runs } = await deliveryOf(
    repo,
    windowedPulls,
    since,
  );
  const conflicts = conflictReport(
    recent.map((record) => byNumber.get(record.number)!),
  );
  const dora = doraReport({
    today: today.toISOString(),
    weeks,
    pulls: windowedPulls,
    hotfixPulls: hotfixesOf(records, since),
    releases,
    releaseOf: (pull) => released.get(pull.number),
    signs,
    runs,
  });
  return output(args, repo, conflicts, dora);
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
