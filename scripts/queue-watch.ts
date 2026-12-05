// A release pull request with auto-merge on and a green CI Gate that the
// merge queue never took (#787, 26.12.1: it waited until auto-merge was
// switched off and on again). Run every 30 minutes from main by
// `.github/workflows/security-automerge.yml`:
//
//   node scripts/queue-watch.ts
//        from the environment: GITHUB_REPOSITORY, READ_TOKEN (the token of
//        the workflow: pull requests, checks and actions read), GH_TOKEN
//        (the release App: pull requests write). Looks only at the open pull
//        request of the branch `release/main`.
/** The branch of the release pull request. */
export const RELEASE_BRANCH = 'release/main';

/** Minutes a green gate may wait for the queue before auto-merge is switched off and on. */
export const WAIT_MINUTES = 10;

/** What the decision needs of a pull request. */
export interface Watched {
  number: number;
  /** Whether auto-merge is on. */
  autoMerge: boolean;
  /** GitHub's `mergeable_state`. */
  state: string;
  /** When the CI Gate of the head completed with success; null when it did not. */
  gateDoneAt: string | null;
  /** The branches of the merge group runs of the last hour. */
  queueBranches: readonly string[];
}

/** Whether a merge group run names the pull request (`gh-readonly-queue/main/pr-<n>-<sha>`). */
export const inQueue = (branches: readonly string[], pull: number): boolean =>
  branches.some((name) => name.includes(`/pr-${pull}-`));

/**
 * Whether the queue missed the pull request: auto-merge on, nothing blocks
 * it (`clean`), its gate has been green for more than WAIT_MINUTES, and no
 * merge group run of the last hour names it.
 */
export function stuck(watched: Watched, clock: number): boolean {
  if (!watched.autoMerge || watched.state !== 'clean') return false;
  if (watched.gateDoneAt === null) return false;
  const waited = (clock - Date.parse(watched.gateDoneAt)) / 60_000;
  return (
    waited > WAIT_MINUTES && !inQueue(watched.queueBranches, watched.number)
  );
}

export type Fetch = (address: string, init: RequestInit) => Promise<Response>;

const ROOT = 'https://api.github.com';

const headers = (token: string): Record<string, string> => ({
  accept: 'application/vnd.github+json',
  authorization: `Bearer ${token}`,
  'user-agent': 'nova-imperium-queue-watch',
});

async function read<Shape>(
  fetcher: Fetch,
  address: string,
  token: string,
  what: string,
): Promise<Shape> {
  const reply = await fetcher(address, { headers: headers(token) });
  if (!reply.ok) throw new Error(`GitHub: ${what}: ${reply.status}`);
  return (await reply.json()) as Shape;
}

/** Calls a GraphQL mutation on the pull request with the node id `node`. */
async function mutate(
  fetcher: Fetch,
  token: string,
  query: string,
  node: string,
): Promise<void> {
  const reply = await fetcher(`${ROOT}/graphql`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ query, variables: { id: node } }),
  });
  const answer = (await reply.json()) as { errors?: { message: string }[] };
  if (!reply.ok || answer.errors?.length)
    throw new Error(
      `GitHub: auto-merge: ${reply.status} ${answer.errors?.map((item) => item.message).join('; ') ?? ''}`,
    );
}

export const DISABLE =
  'mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }';
export const ENABLE =
  'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }';

interface PullRow {
  number: number;
  node_id: string;
  head: { sha: string };
  auto_merge: unknown;
  mergeable_state?: string;
}

/** When the newest successful CI Gate of the commit completed, or null. */
async function gateDone(
  fetcher: Fetch,
  repo: string,
  commit: string,
  token: string,
): Promise<string | null> {
  const checks = await read<{
    check_runs: {
      name: string;
      conclusion: string | null;
      completed_at: string | null;
    }[];
  }>(
    fetcher,
    `${ROOT}/repos/${repo}/commits/${commit}/check-runs?per_page=100`,
    token,
    'checks',
  );
  return (
    checks.check_runs
      .filter(
        (check) => check.name === 'CI Gate' && check.conclusion === 'success',
      )
      .map((check) => check.completed_at)
      .sort()
      .at(-1) ?? null
  );
}

/** Looks at the release pull request and switches auto-merge off and on once when the queue missed it; says what it did. */
export async function watch(
  repo: string,
  readToken: string,
  writeToken: string,
  fetcher: Fetch,
  clock: number,
): Promise<string> {
  const owner = repo.split('/')[0] ?? '';
  const open = await read<PullRow[]>(
    fetcher,
    `${ROOT}/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(RELEASE_BRANCH)}`,
    readToken,
    'release pull request',
  );
  const first = open[0];
  if (!first) return 'No release pull request is open.';
  const pull = await read<PullRow>(
    fetcher,
    `${ROOT}/repos/${repo}/pulls/${first.number}`,
    readToken,
    `pull request #${first.number}`,
  );
  const runs = await read<{ workflow_runs: { head_branch: string }[] }>(
    fetcher,
    `${ROOT}/repos/${repo}/actions/runs?event=merge_group&per_page=50`,
    readToken,
    'merge group runs',
  );
  const watched: Watched = {
    number: pull.number,
    autoMerge: Boolean(pull.auto_merge),
    state: pull.mergeable_state ?? '',
    gateDoneAt: await gateDone(fetcher, repo, pull.head.sha, readToken),
    queueBranches: runs.workflow_runs.map((entry) => entry.head_branch),
  };
  if (!stuck(watched, clock))
    return `#${pull.number}: nothing to do (auto-merge ${watched.autoMerge ? 'on' : 'off'}, ${watched.state}).`;
  await mutate(fetcher, writeToken, DISABLE, pull.node_id);
  await mutate(fetcher, writeToken, ENABLE, pull.node_id);
  return `#${pull.number}: the queue had not taken it; auto-merge switched off and on.`;
}

async function main(): Promise<number> {
  const vars = process.env;
  console.log(
    await watch(
      vars.GITHUB_REPOSITORY ?? '',
      vars.READ_TOKEN ?? '',
      vars.GH_TOKEN ?? '',
      fetch,
      Date.now(),
    ),
  );
  return 0;
}

if (import.meta.main)
  main().then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
