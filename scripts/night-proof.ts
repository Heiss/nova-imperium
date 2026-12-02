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
import { execFileSync } from 'node:child_process';
import { runCli } from './cli.ts';

/** The workflows that make the complete night: the unit and E2E suite and the image, the mutation run, the migration tests. */
export const NIGHT_WORKFLOWS = [
  'ci.yml',
  'mutation.yml',
  'migrations-nightly.yml',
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
export function proofRun(runs: unknown, sha: string, repo: string): Run | null {
  const list = (runs as { workflow_runs?: unknown })?.workflow_runs;
  if (!Array.isArray(list)) return null;
  const found = list
    .filter(isRun)
    .filter(
      (run) =>
        run.event === 'schedule' &&
        run.status === 'completed' &&
        run.conclusion === 'success' &&
        run.head_sha === sha &&
        run.head_branch === 'main' &&
        run.head_repository?.full_name === repo,
    )
    .sort((a, b) => b.id - a.id);
  return found[0] ?? null;
}

/** What proves the commit: one line naming the three runs, or '' when one is missing. */
export function nightProof(api: Api, sha: string, repo: string): string {
  if (!/^[0-9a-f]{40}$/.test(sha) || !/^[\w.-]+\/[\w.-]+$/.test(repo))
    return '';
  const proofs: string[] = [];
  for (const workflow of NIGHT_WORKFLOWS) {
    let runs: unknown;
    try {
      runs = api(
        `/repos/${repo}/actions/workflows/${workflow}/runs?event=schedule&head_sha=${sha}&per_page=20`,
      );
    } catch {
      return '';
    }
    const run = proofRun(runs, sha, repo);
    if (!run) return '';
    proofs.push(`${workflow} run ${run.id} (${run.html_url ?? 'no url'})`);
  }
  return `the complete night run of main ${sha}: ${proofs.join(', ')}`;
}

/** The REST API through gh, which reads GH_TOKEN. */
const gh: Api = (path) =>
  JSON.parse(
    execFileSync('gh', ['api', '--method', 'GET', path], {
      encoding: 'utf8',
      maxBuffer: 32 << 20,
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  ) as unknown;

function main(): number {
  const sha = process.argv[2] ?? '';
  const proof = nightProof(gh, sha, process.env.GITHUB_REPOSITORY ?? '');
  console.log(`reuse=${proof.replace(/[\r\n]/g, ' ')}`);
  return 0;
}

if (import.meta.main) runCli(main);
