// The shared types, constants and small helpers of the loop queue (#697): the
// data of GitHub as the core sees it, the entries, the packages and the queue.
// `loop-queue.ts` orders, `loop-packages.ts` cuts packages and
// `loop-context.ts` writes their context packs; they import this file and no
// one another.

export interface Issue {
  number: number;
  title: string;
  labels: readonly string[];
  createdAt: string;
  /** The date of the first comment that starts with „Geklärt“, or null. */
  geklaert: string | null;
  /** The open issues that block it (native „blocked by“). */
  blockedBy: readonly number[];
  /** The start of the last question of a `frage-owner` issue, or null. */
  question: string | null;
  /** The parent issue (native sub-issues), or null. */
  parent: number | null;
  /** The sub-issues of the issue, open and closed. */
  children: readonly { number: number; closed: boolean }[];
  /** The body, for the acceptance criteria and the files and pages it names. */
  body: string;
  /** The texts of the „Geklärt“ comments, and no other comment. */
  decisions: readonly string[];
  /** When the label `in progress` was put on (the last event), or null. */
  progressSince: string | null;
}

export interface Pull {
  number: number;
  title: string;
  branch: string;
  author: string;
  draft: boolean;
  createdAt: string;
  /** The result of the check run „CI Gate“ on the head. */
  ciGate: 'success' | 'failure' | 'pending' | 'none';
  /** The merge state of GitHub: dirty = conflict, behind = head behind main. */
  state: 'clean' | 'behind' | 'dirty' | 'blocked' | 'unknown';
  /** The issues the pull request closes („Closes #n“ in its description). */
  closes: readonly number[];
  /** The versions of a Renovate update, from its description. */
  update: { from: string; to: string } | null;
  /** A security update of Renovate („[SECURITY]“ at the end of the title). */
  security: boolean;
  /** The files of its diff (own pull requests only). */
  files: readonly string[];
  /** Its open review threads, one line each (own pull requests only). */
  reviews: readonly string[];
  /** The first red job besides the gate, with a short excerpt of its log. */
  failure: { jobName: string; excerpt: string } | null;
}

export interface Nightly {
  workflow: string;
  conclusion: 'success' | 'failure' | 'none';
  url: string;
}

/** The lines of one gate file (`ratchets/`, `name-floors.txt`, …). */
export interface GateFile {
  file: string;
  lines: readonly string[];
}

export interface Snapshot {
  moment: string;
  issues: readonly Issue[];
  pulls: readonly Pull[];
  /** Closed issues that pull requests name. */
  closed: readonly number[];
  nightly: readonly Nightly[];
  /** Whether a release pull request (branch release/main) is open. */
  releasePull: boolean;
  release: {
    /** The content of `VERSION` on main. */
    version: string | null;
    /** The names of the release tags. */
    tags: readonly string[];
    /** The file names under okf/log that hold „-retro-“. */
    retroFiles: readonly string[];
  };
  /** The names of the branches `claude/…` on the remote. */
  branches: readonly string[];
  /** The ratchet and budget files of the checkout, for the context packs. */
  gates: readonly GateFile[];
}

export type Stage = 0 | 1 | 2 | 3 | 4;

export interface Entry {
  kind: 'issue' | 'nightly' | 'security-pull' | 'renovate' | 'retro';
  number: number | null;
  /** What names the work in a branch and a file: the issue number, the workflow, the version. */
  key: string;
  title: string;
  stage: Stage;
  reason: string;
  /** What the entries of a stage are sorted by: the date of „Geklärt“, else of creation. */
  date: string;
  domains: string[];
  /** The parent issue, or null. */
  parent: number | null;
  /** A child of a parent that has a child merged or in progress: it comes first on its stage. */
  started: boolean;
  /** A parent whose children are all closed: its own last package. */
  closing: boolean;
}

/** The family fields of the entries that are no issue. */
export const NO_FAMILY = {
  parent: null,
  started: false,
  closing: false,
} as const;

export interface Blocked {
  number: number;
  title: string;
  reasons: string[];
}

export type PullStatus =
  | 'draft'
  | 'conflict'
  | 'ci red'
  | 'ci pending'
  | 'behind main'
  | 'no ci'
  | 'state unknown'
  | 'design study'
  | 'ready to merge';

export interface PullLine {
  number: number;
  title: string;
  status: PullStatus;
}

export type UpdateKind = 'patch' | 'minor' | 'major' | 'digest';
export type RenovateAction =
  'merge' | 'rebase' | 'wait' | 'owner' | 'repair' | 'skip: red';

export interface RenovateLine {
  number: number;
  title: string;
  kind: UpdateKind;
  action: RenovateAction;
}

/** One pull request of work: an existing one, a new one, or the Renovate updates. */
export interface Package {
  /** The name of the context pack file: `pr-663`, `issue-697`, `renovate-updates`. */
  name: string;
  kind: 'pull' | 'new' | 'renovate';
  /** The existing pull request, or null. */
  pull: number | null;
  /** A new package: the proposed branch. */
  branch: string | null;
  /** A Renovate package: its pull requests. */
  pulls: number[];
  /** The issues it implements (`Closes #a, #b`). */
  issues: number[];
  /** The stage of its rank; null for an existing own pull request, which comes first. */
  stage: Stage | null;
  reason: string;
  /** Why the issues are bundled; for an existing pull request what it needs. */
  note: string;
  /** The path of the context pack. */
  pack: string;
  /** The estimate of the tokens of the pack (characters / 4). */
  tokens: number;
  /** A warning when the pack is above the budget, else null. */
  warning: string | null;
}

export interface Queue {
  /** tag: a release is being tagged, wait; build: take the next package; idle: nothing may be built; release: no issue is ready or taken. */
  phase: 'tag' | 'build' | 'idle' | 'release';
  /** The next work: what the first package or, without one, the first entry names. */
  next: Entry | null;
  /** All buildable entries in order, for the tests; the output names only the packages. */
  buildable: Entry[];
  /** At most PACKAGE_LIMIT packages: stage 1 first, then own pull requests, then by stage. */
  packages: Package[];
  /** The text of each context pack by its name. */
  contexts: Record<string, string>;
  blocked: Blocked[];
  toClarify: number[];
  releasePull: boolean;
  release: { version: string | null; missingRetros: string[] };
  pulls: {
    owned: number;
    limit: number;
    room: boolean;
    next: number | null;
    lines: PullLine[];
  };
  builders: { active: number; limit: number; free: number };
  renovate: RenovateLine[];
  questions: { number: number; title: string; start: string }[];
  stale: {
    issues: { number: number; days: number }[];
    pulls: { number: number; closes: number[] }[];
    /** `in progress` for days without a branch or a pull request. */
    progress: { number: number; days: number }[];
  };
  nightly: Nightly[];
  idle: string[];
}

/** Up to four own pull requests may be open at a time (owner, 2026-11-16). */
export const OWN_PULL_LIMIT = 4;

/** At most three packages are named, „fewer is more“ (owner, 2026-12-03). */
export const PACKAGE_LIMIT = 3;

/** At most four issues in one package [V] (owner, 2026-12-03: bundles by domain label only). */
export const BUNDLE_LIMIT = 4;

/** At most two subagents build at the same time (owner, 2026-11-16). */
export const BUILDER_LIMIT = 2;

/** The domain labels, in the order the loop looked them up (the bundling rule). */
export const DOMAINS = [
  'delivery',
  'architecture',
  'security',
  'performance',
  'gameplay',
  'social',
  'ui',
] as const;

/**
 * The OKF page each domain adds to a context pack, a path only [V]: the
 * domains have no page of their own, so the nearest page of the bundle is
 * taken (okf/ops/loop.md, „Domains“).
 */
export const DOMAIN_PAGES: ReadonlyMap<string, string> = new Map([
  ['delivery', 'okf/ops/branching-release.md'],
  ['architecture', 'okf/architecture/system.md'],
  ['security', 'okf/security/review.md'],
  ['performance', 'okf/architecture/performance-audit.md'],
  ['gameplay', 'okf/index.md'],
  ['social', 'okf/index.md'],
  ['ui', 'okf/features/interface.md'],
]);

/**
 * What the subagents do while no issue may be built, in this order [V]; the
 * result is an issue and, for a small finding, a prepared branch.
 */
export const IDLE_TOPICS: readonly string[] = [
  'Review with the code-review skill of code nobody touched lately',
  'Cleanup and structure: duplicated rules, hand-kept lists, files that grow, ratchets that could fall',
  'Design patterns that raise quality, technical debt, performance ideas (with a measurement where one is cheap)',
  'The weekly DORA and loop metrics: merges per day, waiting time, red runs and their causes, tokens',
  'OKF hygiene: contradicting [E], dead links, stale „not built yet“, the prompt behind OKF',
  'Surviving mutants, recurring causes of old retrospectives and red runs turned into gates',
  'The slowest tests, the Lexicanum against the code, the operator docs against the CLI',
  'A balance simulation of economy and battle (the owner decides the values)',
  'The backlog: duplicates, done and stale ideas proposed for closing; the updates waiting for the owner',
  'Tests that look superfluous are only proposed in an issue, never removed',
  'Gaps and new questions for the owner (frage-owner)',
  'Ideas that fit the existing features and research on technologies that help the game or the loop (idea, with sources)',
  'Preparation of the next issues: decisions, red team, acceptance criteria',
];

export const hasLabel = (issue: Issue, label: string): boolean =>
  issue.labels.includes(label);

export const domainsOf = (issue: Issue): string[] =>
  issue.labels
    .filter((label) => label.startsWith('domain:'))
    .map((label) => label.slice('domain:'.length))
    .sort();

export const isOwn = (pull: Pull): boolean => pull.branch.startsWith('claude/');
export const isRenovate = (pull: Pull): boolean =>
  pull.author === 'renovate[bot]';

/** A design study (`docs/design`) does not count toward the limit of open pull requests (owner, 2026-11-16). */
export const isDesignStudy = (pull: Pull): boolean =>
  /design stud|^docs:/i.test(pull.title) ||
  (pull.files.length > 0 &&
    pull.files.every((file) => file.startsWith('docs/design/')));

export const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

export const compareNumbers = (left: number, right: number): number =>
  left - right;

/** The numbers an own pull request names: its description, its title and its branch. */
export function namedBy(pull: Pull): number[] {
  // A design study stays on its branch: it takes no issue (review of #701).
  if (isDesignStudy(pull)) return [];
  const numbers = new Set<number>(pull.closes);
  if (isOwn(pull)) {
    for (const found of pull.title.matchAll(/#(\d+)/g))
      numbers.add(Number(found[1]));
    const tail = /-(\d+)$/.exec(pull.branch);
    if (tail) numbers.add(Number(tail[1]));
  }
  return [...numbers];
}

/** The pull requests that name each issue, the lowest number first. */
export function takenBy(pulls: readonly Pull[]): Map<number, number[]> {
  const taken = new Map<number, number[]>();
  for (const pull of [...pulls].sort(
    (left, right) => left.number - right.number,
  ))
    for (const number of namedBy(pull))
      taken.set(number, [...(taken.get(number) ?? []), pull.number]);
  return taken;
}

export function pullStatus(pull: Pull): PullStatus {
  if (isDesignStudy(pull)) return 'design study';
  if (pull.draft) return 'draft';
  if (pull.state === 'dirty') return 'conflict';
  if (pull.ciGate === 'failure') return 'ci red';
  if (pull.ciGate === 'pending') return 'ci pending';
  if (pull.state === 'behind') return 'behind main';
  // GitHub has not worked out the merge state yet: not „ready to merge“.
  if (pull.state === 'unknown') return 'state unknown';
  return pull.ciGate === 'none' ? 'no ci' : 'ready to merge';
}

/** The stage of an issue by its labels, or null when it is no candidate. */
export function stageOf(issue: Issue): { stage: Stage; reason: string } | null {
  if (hasLabel(issue, 'blocks-ci')) return { stage: 1, reason: 'blocks-ci' };
  if (hasLabel(issue, 'bug') && hasLabel(issue, 'domain:security'))
    return { stage: 1, reason: 'security bug' };
  if (hasLabel(issue, 'prio:hoch')) return { stage: 2, reason: 'prio:hoch' };
  // A follow-up goes on the last stage, without „Geklärt“ (owner, 2026-12-03, round 4).
  if (hasLabel(issue, 'follow-up')) return { stage: 4, reason: 'follow-up' };
  if (hasLabel(issue, 'prio:niedrig'))
    return { stage: 4, reason: 'prio:niedrig' };
  if (hasLabel(issue, 'ready')) return { stage: 3, reason: 'ready, Geklärt' };
  return null;
}

export const numbersText = (numbers: readonly number[]): string =>
  numbers.map((number) => `#${number}`).join(', ');

const PRIORITY_LABELS = ['prio:hoch', 'prio:niedrig'];

/** The labels of a child: its own, and the priority of its parent when it has none of its own (owner, 2026-12-03). */
export function inheritedLabels(
  labels: readonly string[],
  parentLabels: readonly string[],
): string[] {
  if (PRIORITY_LABELS.some((label) => labels.includes(label)))
    return [...labels];
  return [
    ...labels,
    ...PRIORITY_LABELS.filter((label) => parentLabels.includes(label)),
  ];
}
