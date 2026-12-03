// What the loop queue reads from GitHub (#697): REST through `gh api` only
// (GraphQL is refused in the sessions), many calls at once, and the checkout's
// gate files. The core `buildQueue` never calls this; it gets a `Snapshot`.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { compareNumbers, isDesignStudy, isOwn, stageOf } from './loop-model.ts';
import type { GateFile, Issue, Nightly, Pull, Snapshot } from './loop-model.ts';

/** One call of the REST API: the parsed answer. */
export type RestApi = (path: string) => Promise<unknown>;

const execFileAsync = promisify(execFile);

/** The REST API through gh (GH_TOKEN): the parsed answer, or the text of an answer that is no JSON (a job log). */
export const ghApi: RestApi = async (path) => {
  const { stdout } = await execFileAsync(
    'gh',
    ['api', '--method', 'GET', path],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  try {
    return JSON.parse(stdout);
  } catch {
    return stdout;
  }
};

/** The results of `work` over the items, at most `limit` at a time, in the order of the items. */
async function inParallel<Item, Result>(
  items: readonly Item[],
  work: (item: Item) => Promise<Result>,
  limit = 8,
): Promise<Result[]> {
  const results: Result[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

/** `owner/name` from the address of a remote. */
export function repoOf(remote: string): string {
  // No regular expression for the trailing slashes: it would be polynomial.
  let cleaned = remote;
  while (cleaned.endsWith('/')) cleaned = cleaned.slice(0, -1);
  if (cleaned.endsWith('.git')) cleaned = cleaned.slice(0, -'.git'.length);
  const parts = cleaned.split(/[/:]/);
  return `${parts.at(-2)}/${parts.at(-1)}`;
}

interface IssueRecord {
  number: number;
  title: string;
  labels: { name: string }[];
  created_at: string;
  comments: number;
  body: string | null;
  pull_request?: unknown;
  parent_issue_url?: string | null;
  sub_issues_summary?: { total: number };
}

async function pages<Record>(github: RestApi, path: string): Promise<Record[]> {
  const records: Record[] = [];
  for (let page = 1; ; page++) {
    const batch = (await github(`${path}&page=${page}`)) as Record[];
    if (!batch.length) return records;
    records.push(...batch);
  }
}

/** The start of the last numbered question in the section „Offene Fragen“ of a body. */
function questionOf(body: string): string | null {
  const start = body.indexOf('## Offene Fragen');
  if (start < 0) return null;
  const rest = body.slice(start + '## Offene Fragen'.length);
  const finish = rest.search(/\n## /);
  const questions = (finish < 0 ? rest : rest.slice(0, finish))
    .split('\n')
    .filter((line) => /^\d+\.\s/.test(line.trim()));
  const last = questions.at(-1)?.trim();
  return last ? last.slice(0, 160) : null;
}

const NIGHTLY = ['ci.yml', 'mutation.yml', 'migrations-nightly.yml'];

/** The „Geklärt“ comments of an issue: the date of the first, and the text of each; no other comment is kept. */
async function decisionsOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<{ geklaert: string | null; decisions: string[] }> {
  const comments = (await github(
    `${base}/issues/${number}/comments?per_page=100`,
  )) as { body: string; created_at: string }[];
  const found = comments.filter((comment) =>
    comment.body.trimStart().startsWith('Geklärt'),
  );
  return {
    geklaert: found[0]?.created_at ?? null,
    decisions: found.map((comment) => comment.body),
  };
}

/** The sub-issues of an issue, open and closed (native parent and child). */
async function childrenOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<Issue['children']> {
  const children = (await github(
    `${base}/issues/${number}/sub_issues?per_page=100`,
  )) as { number: number; state: string }[];
  return children.map((child) => ({
    number: child.number,
    closed: child.state === 'closed',
  }));
}

/** When the label `in progress` was put on an issue: the time of its last „labeled“ event, or null. */
async function progressSinceOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<string | null> {
  const events = await pages<{
    event: string;
    created_at: string;
    label?: { name: string };
  }>(github, `${base}/issues/${number}/events?per_page=100`);
  const labeled = events.filter(
    (item) => item.event === 'labeled' && item.label?.name === 'in progress',
  );
  return labeled.at(-1)?.created_at ?? null;
}

/** The number of the parent issue from its address, or null. */
function parentOf(address: string | null | undefined): number | null {
  const last = Number(address?.split('/').at(-1));
  return Number.isInteger(last) && last > 0 ? last : null;
}

/** The open issues that block an issue (native „blocked by“). */
async function blockersOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<number[]> {
  const blockers = (await github(
    `${base}/issues/${number}/dependencies/blocked_by`,
  )) as { number: number; state: string }[];
  return blockers
    .filter((blocker) => blocker.state === 'open')
    .map((blocker) => blocker.number);
}

const NO_TEXT = { geklaert: null, decisions: [] as string[] };

/** Which of the reads an issue needs: only candidates and taken issues have comments that matter. */
function readsOf(
  record: IssueRecord,
  fields: Omit<
    Issue,
    | 'geklaert'
    | 'blockedBy'
    | 'question'
    | 'children'
    | 'decisions'
    | 'progressSince'
  >,
): { text: boolean; blockers: boolean } {
  const candidate =
    stageOf({
      ...fields,
      geklaert: null,
      blockedBy: [],
      question: null,
      children: [],
      decisions: [],
      progressSince: null,
    }) !== null;
  const taken = ['frage-owner', 'in progress', 'in review'].some((label) =>
    fields.labels.includes(label),
  );
  return {
    text: (candidate || taken) && record.comments > 0,
    blockers: candidate && !taken,
  };
}

async function fetchIssue(
  github: RestApi,
  base: string,
  record: IssueRecord,
): Promise<Issue> {
  const labels = record.labels.map((label) => label.name);
  const fields = {
    number: record.number,
    title: record.title,
    labels,
    createdAt: record.created_at,
    body: record.body ?? '',
    parent: parentOf(record.parent_issue_url),
  };
  const reads = readsOf(record, fields);
  const [text, blockedBy, children, progressSince] = await Promise.all([
    reads.text
      ? decisionsOf(github, base, record.number)
      : Promise.resolve(NO_TEXT),
    reads.blockers
      ? blockersOf(github, base, record.number)
      : Promise.resolve([]),
    (record.sub_issues_summary?.total ?? 0) > 0
      ? childrenOf(github, base, record.number)
      : Promise.resolve([]),
    labels.includes('in progress')
      ? progressSinceOf(github, base, record.number)
      : Promise.resolve(null),
  ]);
  const question = labels.includes('frage-owner')
    ? questionOf(record.body ?? '')
    : null;
  return { ...fields, ...text, blockedBy, question, children, progressSince };
}

/** The result of the check run „CI Gate“ among the check runs of a head. */
function ciGateOf(checks: readonly CheckRun[]): Pull['ciGate'] {
  const gate = checks.find((check) => check.name === 'CI Gate');
  if (!gate) return 'none';
  if (gate.status !== 'completed') return 'pending';
  return gate.conclusion === 'success' ? 'success' : 'failure';
}

interface PullDetail {
  number: number;
  title: string;
  body: string | null;
  draft: boolean;
  created_at: string;
  user: { login: string };
  head: { ref: string; sha: string };
  mergeable_state: string;
}

const MERGE_STATES = ['clean', 'behind', 'dirty', 'blocked'];

function pullOf(full: PullDetail, ciGate: Pull['ciGate']): Pull {
  const body = full.body ?? '';
  const versions = /`([^`]+)`\s*→\s*`([^`]+)`/.exec(body);
  const closing = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;
  return {
    number: full.number,
    title: full.title,
    branch: full.head.ref,
    author: full.user.login,
    draft: full.draft,
    createdAt: full.created_at,
    ciGate,
    state: (MERGE_STATES.includes(full.mergeable_state)
      ? full.mergeable_state
      : 'unknown') as Pull['state'],
    closes: [...body.matchAll(closing)].map((found) => Number(found[1])),
    update: versions ? { from: versions[1]!, to: versions[2]! } : null,
    security: /\[SECURITY\]\s*$/.test(full.title),
    files: [],
    reviews: [],
    failure: null,
  };
}

interface CheckRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s*/;

/** How many lines of a job log a context pack keeps. */
export const EXCERPT_LINES = 12;

/** The lines of a job log that tell what failed: the last ones that name an error, else the last lines. */
export function excerptOf(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.replace(TIMESTAMP, '').trimEnd())
    .filter((line) => line.length > 0);
  const errors = lines.filter((line) => /error|fail|✗|×|✘/i.test(line));
  return (errors.length ? errors : lines)
    .slice(-EXCERPT_LINES)
    .map((line) => line.slice(0, 200))
    .join('\n');
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The first red job besides the gate, with the excerpt of its log. */
async function failureOf(
  github: RestApi,
  base: string,
  runs: readonly CheckRun[],
): Promise<Pull['failure']> {
  const failed = runs.find(
    (check) => check.name !== 'CI Gate' && check.conclusion === 'failure',
  );
  if (!failed) return null;
  try {
    const text = await github(`${base}/actions/jobs/${failed.id}/logs`);
    return { jobName: failed.name, excerpt: excerptOf(String(text)) };
  } catch (error) {
    return {
      jobName: failed.name,
      excerpt: `(log not readable: ${messageOf(error)})`,
    };
  }
}

/** The open review threads of a pull request, one line each: `path:line` and the start of the first comment. */
async function reviewsOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<string[]> {
  try {
    const threads = (await github(
      `${base}/pulls/${number}/ccr/review_threads`,
    )) as {
      resolved: boolean;
      path: string;
      line: number | null;
      comment_ids: number[];
    }[];
    return await inParallel(
      threads.filter((thread) => !thread.resolved),
      async (thread) => {
        const first = (await github(
          `${base}/pulls/comments/${thread.comment_ids[0]}`,
        )) as { body: string };
        const text = first.body.split('\n')[0]!.slice(0, 160);
        return `${thread.path}:${thread.line ?? '?'} ${text}`;
      },
    );
  } catch (error) {
    return [`(review threads not readable: ${messageOf(error)})`];
  }
}

/** The files of the diff of a pull request. */
async function filesOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<string[]> {
  const changed = (await github(
    `${base}/pulls/${number}/files?per_page=100`,
  )) as { filename: string }[];
  return changed.map((file) => file.filename);
}

async function fetchPull(
  github: RestApi,
  base: string,
  number: number,
): Promise<Pull> {
  const full = (await github(`${base}/pulls/${number}`)) as PullDetail;
  const checks = (await github(
    `${base}/commits/${full.head.sha}/check-runs?per_page=100`,
  )) as { check_runs: CheckRun[] };
  const pull = pullOf(full, ciGateOf(checks.check_runs));
  if (!isOwn(pull) || isDesignStudy(pull)) return pull;
  const [files, reviews, failure] = await Promise.all([
    filesOf(github, base, number),
    reviewsOf(github, base, number),
    failureOf(github, base, checks.check_runs),
  ]);
  return { ...pull, files, reviews, failure };
}

async function fetchNightly(
  github: RestApi,
  base: string,
  workflow: string,
): Promise<Nightly> {
  const answer = (await github(
    `${base}/actions/workflows/${workflow}/runs?branch=main&event=schedule&per_page=1`,
  )) as {
    workflow_runs: {
      conclusion: string | null;
      html_url: string;
      status: string;
    }[];
  };
  const latest = answer.workflow_runs[0];
  if (latest?.status !== 'completed')
    return { workflow, conclusion: 'none', url: '' };
  return {
    workflow,
    conclusion: latest.conclusion === 'success' ? 'success' : 'failure',
    url: latest.html_url,
  };
}

/** VERSION on main, the release tags and the retrospectives of okf/log. */
async function fetchRelease(
  github: RestApi,
  base: string,
): Promise<Snapshot['release']> {
  const [file, tags, files] = await Promise.all([
    github(`${base}/contents/VERSION?ref=main`) as Promise<{ content: string }>,
    pages<{ name: string }>(github, `${base}/tags?per_page=100`),
    github(`${base}/contents/okf/log?ref=main`) as Promise<{ name: string }[]>,
  ]);
  return {
    version:
      Buffer.from(file.content, 'base64').toString('utf8').trim() || null,
    tags: tags.map((entry) => entry.name),
    retroFiles: files
      .map((item) => item.name)
      .filter((name) => name.includes('-retro-')),
  };
}

/** The numbers of the closed issues among the ones the pull requests name. */
async function closedAmong(
  github: RestApi,
  base: string,
  numbers: readonly number[],
): Promise<number[]> {
  const states = await inParallel(numbers, async (number) => ({
    number,
    state: ((await github(`${base}/issues/${number}`)) as { state: string })
      .state,
  }));
  return states
    .filter((item) => item.state === 'closed')
    .map((item) => item.number)
    .sort(compareNumbers);
}

/** Everything the core needs, by REST only, many calls at once. */
export async function fetchSnapshot(
  github: RestApi,
  repo: string,
  moment: string,
  gates: readonly GateFile[] = [],
): Promise<Snapshot> {
  const base = `repos/${repo}`;
  const [records, listed, nightly, release, refs] = await Promise.all([
    pages<IssueRecord>(github, `${base}/issues?state=open&per_page=100`),
    pages<{ number: number }>(github, `${base}/pulls?state=open&per_page=100`),
    inParallel(NIGHTLY, (workflow) => fetchNightly(github, base, workflow)),
    fetchRelease(github, base),
    // One call: this endpoint answers every ref and ignores `page`, so `pages` would never stop.
    github(`${base}/git/matching-refs/heads/claude`) as Promise<
      { ref: string }[]
    >,
  ]);
  const [issues, pulls] = await Promise.all([
    inParallel(
      records.filter((record) => record.pull_request === undefined),
      (record) => fetchIssue(github, base, record),
    ),
    inParallel(listed, (record) => fetchPull(github, base, record.number)),
  ]);
  const open = new Set(issues.map((issue) => issue.number));
  const named = [...new Set(pulls.flatMap((pull) => pull.closes))].filter(
    (number) => !open.has(number),
  );
  return {
    moment,
    issues,
    pulls,
    closed: await closedAmong(github, base, named),
    nightly,
    releasePull: pulls.some((pull) => pull.branch === 'release/main'),
    release,
    branches: refs.map((found) => found.ref.replace('refs/heads/', '')),
    gates,
  };
}
