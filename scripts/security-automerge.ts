// Auto-merge of Renovate security pull requests by severity (#572; owner,
// 2026-12-01): Renovate merges nothing by itself; this script, run by
// `.github/workflows/security-automerge.yml` for a Renovate pull request with
// the label `security`, reads the open Dependabot alerts of the packages
// the pull request updates and turns on auto-merge (squash) only when an
// alert it fixes is of severity high or critical. Every other pull request
// gets a comment with the reason and stays for the release loop.
//
//   node scripts/security-automerge.ts sweep
//        every open Renovate security pull request that has no auto-merge
//        yet, one after the other; run every 30 minutes from main by the
//        workflow (owner, 2026-12-05: `pull_request_target` no longer
//        starts in the organization, #787); from the environment:
//        GITHUB_REPOSITORY, GH_TOKEN (the release App: Dependabot alerts
//        read, pull requests and contents write)
//   node scripts/security-automerge.ts
//        one pull request, from the environment: PR_NUMBER, PR_NODE_ID,
//        PR_BODY, GITHUB_REPOSITORY, GH_TOKEN

/** The label Renovate gives its security pull requests (renovate.json) [V]. */
export const SECURITY_LABEL = 'security';

/** The label of a pull request that goes to the owner (owner, 2026-12-01, PR #573). */
export const OWNER_LABEL = 'frage-owner';

/** The severities that merge by themselves. */
export const MERGING: ReadonlySet<string> = new Set(['high', 'critical']);

/** The marker of the script's comment. */
export const MARKER = '<!-- security-automerge -->';

/** A package a pull request updates, with the version it updates to. */
export interface Update {
  name: string;
  to: string;
}

/** What the script reads of a Dependabot alert. */
export interface Alert {
  number: number;
  severity: string;
  name: string;
  /** The first version without the hole, or null when there is none. */
  patched: string | null;
}

// Renovate's table: „| [name](link) | … | `1.2.3` -> `1.2.4` |“, the arrow
// also as „→“; read cell by cell.
const NAME = /^\[([^\]\s]+)\]\(/;
const CHANGE = /`[^`]*`\s{0,9}(?:->|→)\s{0,9}`([^`]+)`/;

/** The package and the version of one row of the table, or null. */
function updateOf(line: string): Update | null {
  if (!line.startsWith('|')) return null;
  const cells = line.split('|').map((c) => c.trim());
  const name = NAME.exec(cells[1] ?? '')?.[1];
  const to = cells.map((c) => CHANGE.exec(c)?.[1]).find(Boolean);
  return name && to ? { name, to } : null;
}

/**
 * The part of the description above Renovate's release notes: they start
 * after a line of dashes or a `<details>` and are text of the upstream
 * projects, which anyone can write (review of #573).
 */
function tableOf(body: string): string[] {
  const lines = body.split('\n');
  const end = lines.findIndex((line) =>
    /^(?:-{3,}|<details)/.test(line.trim()),
  );
  return end < 0 ? lines : lines.slice(0, end);
}

/** The packages of Renovate's table in the body, each once, in order. */
export function updatesOf(body: string): Update[] {
  const seen = new Map<string, Update>();
  for (const line of tableOf(body)) {
    const u = updateOf(line.trim());
    if (u && !seen.has(u.name)) seen.set(u.name, u);
  }
  return [...seen.values()];
}

/** A file of a pull request as GitHub lists it; `patch` is missing for a large one. */
export interface ChangedFile {
  filename: string;
  patch?: string;
}

const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/** Whether an added line of a manifest or a lockfile sets the package to the version. */
function adds(line: string, update: Update): boolean {
  const name = escape(update.name);
  const to = escape(update.to);
  const edge = `(?:^|[\\s'"])`;
  // pnpm-lock.yaml: „  vite@8.3.8:“, also quoted and with a peer suffix.
  if (new RegExp(`${edge}${name}@${to}(?:[\\s'":(]|$)`).test(line)) return true;
  // package.json: „"vite": "^8.3.8"“.
  return (
    new RegExp(`"${name}"\\s*:`).test(line) &&
    new RegExp(`[\\s"^~=v]${to}"`).test(line)
  );
}

/**
 * The updates the pull request really makes: those an added line of a
 * package.json or pnpm-lock.yaml in its changes names at that version. A
 * package of the description without such a line is a claim, not a change
 * (review of #573).
 */
export function verified(
  updates: readonly Update[],
  files: readonly ChangedFile[],
): Update[] {
  const added = files
    .filter((f) =>
      /(?:^|\/)(?:package\.json|pnpm-lock\.yaml)$/.test(f.filename),
    )
    .flatMap((f) => (f.patch ?? '').split('\n'))
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'));
  return updates.filter((u) => added.some((line) => adds(line, u)));
}

/** The numbers of a version „v1.2.3-x“ → [1, 2, 3], or null for any other text. */
function numbers(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether `version` is at or above `least`; false when one is no version. */
export function atLeast(version: string, least: string): boolean {
  const a = numbers(version);
  const b = numbers(least);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

/** The alerts the updates close: same package, updated to its first patched version or above. */
export const fixedBy = (
  updates: readonly Update[],
  alerts: readonly Alert[],
): Alert[] =>
  alerts.filter(
    (a) =>
      a.patched !== null &&
      updates.some((u) => u.name === a.name && atLeast(u.to, a.patched!)),
  );

export type Decision =
  | { merge: true; alerts: number[] }
  | { merge: false; comment: string; owner: boolean };

const list = (alerts: readonly Alert[]): string =>
  alerts.map((a) => `#${a.number} (${a.severity})`).join(', ');

/** What to do with the pull request [V]. */
export function decide(
  updates: readonly Update[],
  alerts: readonly Alert[],
): Decision {
  const loop = (text: string): Decision => ({
    merge: false,
    comment: `${MARKER}\n${text}`,
    owner: false,
  });
  if (!updates.length)
    return loop(
      'No package found in the table of the description: no auto-merge. The release loop merges this pull request.',
    );
  const fixed = fixedBy(updates, alerts);
  const severe = fixed.filter((a) => MERGING.has(a.severity));
  if (severe.length)
    return { merge: true, alerts: severe.map((a) => a.number) };
  if (fixed.length)
    return loop(
      `The Dependabot alerts this pull request fixes are below high: ${list(fixed)}. No auto-merge; the release loop merges it.`,
    );
  const open = alerts.filter((a) => MERGING.has(a.severity));
  // High or critical, but the versions match no alert: the owner decides
  // (owner, 2026-12-01, PR #573: the comment and the label frage-owner).
  if (open.length)
    return {
      merge: false,
      comment: `${MARKER}\nNo open Dependabot alert matches the versions of this pull request, but the package has high or critical alerts: ${list(open)}. No auto-merge; this goes to the owner (label ${OWNER_LABEL}).`,
      owner: true,
    };
  return loop(
    'No open Dependabot alert matches this pull request. No auto-merge; the release loop merges it.',
  );
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const API = 'https://api.github.com';

function headers(token: string): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'nova-imperium-security-automerge',
  };
}

/** The part of an alert of GitHub's REST API the script reads. */
interface AlertRow {
  number: number;
  security_vulnerability: {
    severity: string;
    first_patched_version: { identifier: string } | null;
  };
  dependency: { package: { name: string } };
}

/** An alert as the script reads it. */
const alertOf = (r: AlertRow): Alert => ({
  number: r.number,
  severity: r.security_vulnerability.severity,
  name: r.dependency.package.name,
  patched: r.security_vulnerability.first_patched_version?.identifier ?? null,
});

/** The open Dependabot alerts of one package, every page. */
export async function alertsOf(
  fetcher: Fetch,
  repo: string,
  name: string,
  token: string,
): Promise<Alert[]> {
  const out: Alert[] = [];
  for (let page = 1; ; page++) {
    const url = `${API}/repos/${repo}/dependabot/alerts?state=open&package=${encodeURIComponent(name)}&per_page=100&page=${page}`;
    const res = await fetcher(url, { headers: headers(token) });
    if (!res.ok)
      throw new Error(`GitHub: Dependabot alerts of ${name}: ${res.status}`);
    const rows = (await res.json()) as AlertRow[];
    out.push(...rows.map(alertOf));
    if (rows.length < 100) return out;
  }
}

/** The changed files of the pull request, every page (read only). */
export async function filesOf(
  fetcher: Fetch,
  repo: string,
  pr: number,
  token: string,
): Promise<ChangedFile[]> {
  const out: ChangedFile[] = [];
  for (let page = 1; ; page++) {
    const url = `${API}/repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`;
    const res = await fetcher(url, { headers: headers(token) });
    if (!res.ok) throw new Error(`GitHub: files of #${pr}: ${res.status}`);
    const rows = (await res.json()) as ChangedFile[];
    out.push(...rows);
    if (rows.length < 100) return out;
  }
}

/** Turns on auto-merge (squash) for the pull request with the node id `id`. */
export async function enableAutoMerge(
  fetcher: Fetch,
  id: string,
  token: string,
): Promise<void> {
  const res = await fetcher(`${API}/graphql`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      query:
        'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }',
      variables: { id },
    }),
  });
  const answer = (await res.json()) as { errors?: { message: string }[] };
  if (!res.ok || answer.errors?.length)
    throw new Error(
      `GitHub: auto-merge: ${res.status} ${answer.errors?.map((e) => e.message).join('; ') ?? ''}`,
    );
}

/** Writes the comment of the script, once per pull request. */
export async function comment(
  fetcher: Fetch,
  repo: string,
  pr: number,
  text: string,
  token: string,
): Promise<void> {
  const url = `${API}/repos/${repo}/issues/${pr}/comments`;
  const res = await fetcher(`${url}?per_page=100`, { headers: headers(token) });
  if (!res.ok) throw new Error(`GitHub: comments of #${pr}: ${res.status}`);
  const old = (await res.json()) as { body?: string }[];
  if (old.some((c) => c.body === text)) return;
  const sent = await fetcher(url, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ body: text }),
  });
  if (!sent.ok) throw new Error(`GitHub: comment on #${pr}: ${sent.status}`);
}

/** Sets a label on the pull request. */
export async function label(
  fetcher: Fetch,
  repo: string,
  pr: number,
  name: string,
  token: string,
): Promise<void> {
  const res = await fetcher(`${API}/repos/${repo}/issues/${pr}/labels`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ labels: [name] }),
  });
  if (!res.ok) throw new Error(`GitHub: label of #${pr}: ${res.status}`);
}

export interface Run {
  repo: string;
  pull: number;
  nodeId: string;
  body: string;
  token: string;
}

/** The whole run: read, decide, act; answers what it did. */
export async function run(r: Run, fetcher: Fetch): Promise<string> {
  const updates = verified(
    updatesOf(r.body),
    await filesOf(fetcher, r.repo, r.pull, r.token),
  );
  const alerts: Alert[] = [];
  for (const u of updates)
    alerts.push(...(await alertsOf(fetcher, r.repo, u.name, r.token)));
  const decision = decide(updates, alerts);
  if (decision.merge) {
    await enableAutoMerge(fetcher, r.nodeId, r.token);
    return `Auto-merge on: fixes ${decision.alerts.map((n) => `#${n}`).join(', ')}.`;
  }
  await comment(fetcher, r.repo, r.pull, decision.comment, r.token);
  if (decision.owner)
    await label(fetcher, r.repo, r.pull, OWNER_LABEL, r.token);
  return decision.comment.replace(`${MARKER}\n`, '');
}

/** What the sweep reads of a pull request of the REST list. */
export interface PullRow {
  number: number;
  node_id: string;
  body: string | null;
  user: { login: string } | null;
  head: { repo: { full_name: string } | null };
  labels: { name: string }[];
  auto_merge: unknown;
}

/**
 * Whether the sweep looks at the pull request: Renovate's own, from this
 * repository, with the security label, and no auto-merge yet. The code of
 * the pull request is never read; only its description and file list.
 */
export function isSecurityPull(entry: PullRow, repo: string): boolean {
  return (
    entry.user?.login === 'renovate[bot]' &&
    entry.head.repo?.full_name === repo &&
    entry.labels.some((label) => label.name === SECURITY_LABEL) &&
    !entry.auto_merge
  );
}

/** The open pull requests, every page. */
export async function openPulls(
  fetcher: Fetch,
  repo: string,
  token: string,
): Promise<PullRow[]> {
  const found: PullRow[] = [];
  for (let page = 1; ; page++) {
    const address = `${API}/repos/${repo}/pulls?state=open&per_page=100&page=${page}`;
    const reply = await fetcher(address, { headers: headers(token) });
    if (!reply.ok)
      throw new Error(`GitHub: open pull requests: ${reply.status}`);
    const rows = (await reply.json()) as PullRow[];
    found.push(...rows);
    if (rows.length < 100) return found;
  }
}

/** The run for every security pull request without auto-merge; one line each. */
export async function sweep(
  repo: string,
  token: string,
  fetcher: Fetch,
): Promise<string[]> {
  const lines: string[] = [];
  for (const entry of (await openPulls(fetcher, repo, token)).filter((pull) =>
    isSecurityPull(pull, repo),
  ))
    lines.push(
      `#${entry.number}: ${await run(
        {
          repo,
          pull: entry.number,
          nodeId: entry.node_id,
          body: entry.body ?? '',
          token,
        },
        fetcher,
      )}`,
    );
  return lines.length ? lines : ['No security pull request waits.'];
}

async function main(): Promise<number> {
  const env = process.env;
  if (process.argv[2] === 'sweep') {
    for (const line of await sweep(
      env.GITHUB_REPOSITORY ?? '',
      env.GH_TOKEN ?? '',
      fetch,
    ))
      console.log(line);
    return 0;
  }
  const done = await run(
    {
      repo: env.GITHUB_REPOSITORY ?? '',
      pull: Number(env.PR_NUMBER),
      nodeId: env.PR_NODE_ID ?? '',
      body: env.PR_BODY ?? '',
      token: env.GH_TOKEN ?? '',
    },
    fetch,
  );
  console.log(done);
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
