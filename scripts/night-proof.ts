// The proof of a complete night run for a commit of main (#655; owner,
// 2026-12-02): the release pull request runs the complete set only when no
// complete night run exists for the main commit it is built on; if the three
// night workflows all succeeded on exactly that commit, their result counts
// and nothing runs twice.
//
//   node scripts/night-proof.ts <main-sha>
//        prints "reuse=<what proves it>" on success, "reuse=" otherwise;
//        the exit code is 0 either way (an error of the lookup proves nothing)
//
// A night run counts when it is a `schedule` run of its workflow on `main`
// of this repository, for exactly that commit, completed with success. It
// fails closed: any other shape, a fork, an error of the API prove nothing.
// The caller checks that the release head differs from that commit only by
// the release files (VERSION, CHANGELOG.md, changes/): "Detect changes".
import { gh } from './already-tested.ts';
import { runCli } from './cli.ts';

/** The workflows that make the complete night: the unit and E2E suite and the image, the mutation run, the migration tests, the shuffled unit run. */
export const NIGHT_WORKFLOWS = [
  'ci.yml',
  'mutation.yml',
  'migrations-nightly.yml',
  'unit-nightly.yml',
] as const;

export type Api = (path: string) => unknown;

interface Run {
  id: number;
  event?: string;
  status?: string;
  conclusion?: string | null;
  head_sha?: string;
  head_branch?: string;
  html_url?: string;
  head_repository?: { full_name?: string } | null;
}

const isRun = (value: unknown): value is Run =>
  typeof value === 'object' && value !== null && 'id' in value;

/** The night run of one workflow that proves the commit, or null. */
export function proofRun(
  runs: unknown,
  revision: string,
  repo: string,
): Run | null {
  const list = (runs as { workflow_runs?: unknown })?.workflow_runs;
  if (!Array.isArray(list)) return null;
  const found = list
    .filter(isRun)
    .filter(
      (workflowRun) =>
        workflowRun.event === 'schedule' &&
        workflowRun.status === 'completed' &&
        workflowRun.conclusion === 'success' &&
        workflowRun.head_sha === revision &&
        workflowRun.head_branch === 'main' &&
        workflowRun.head_repository?.full_name === repo,
    )
    .sort((first, second) => second.id - first.id);
  return found[0] ?? null;
}

/** What proves the commit: one line naming the three runs, or '' when one is missing. */
export function nightProof(
  apiCall: Api,
  revision: string,
  repo: string,
): string {
  if (!/^[0-9a-f]{40}$/.test(revision) || !/^[\w.-]+\/[\w.-]+$/.test(repo))
    return '';
  const proofs: string[] = [];
  for (const workflow of NIGHT_WORKFLOWS) {
    let runs: unknown;
    try {
      runs = apiCall(
        `/repos/${repo}/actions/workflows/${workflow}/runs?event=schedule&head_sha=${revision}&per_page=20`,
      );
    } catch {
      return '';
    }
    const workflowRun = proofRun(runs, revision, repo);
    if (!workflowRun) return '';
    proofs.push(
      `${workflow} run ${workflowRun.id} (${workflowRun.html_url ?? 'no url'})`,
    );
  }
  return `the complete night run of main ${revision}: ${proofs.join(', ')}`;
}

function main(): number {
  const revision = process.argv[2] ?? '';
  const proof = nightProof(gh, revision, process.env.GITHUB_REPOSITORY ?? '');
  console.log(`reuse=${proof.replace(/[\r\n]/g, ' ')}`);
  return 0;
}

if (import.meta.main) runCli(main);
