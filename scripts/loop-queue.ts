// The order of the work of the release loop as a script (#697; owner,
// 2026-12-03): "you plan with me, the loop gets the order of the issues from a
// script, and what does not fit goes into the script". The loop runs
// `pnpm loop:queue` and takes the first buildable entry; a wrong order is a
// change of this file with a test (src/test/loop-queue.test.ts), never a rule
// in .claude/loop.md.
//
//   pnpm loop:queue            Markdown for reading
//   pnpm loop:queue --json     the same as JSON for the loop
//
// Data: GitHub REST through `gh api` only (GraphQL is refused in the
// sessions): open issues and pull requests, the first „Geklärt“ comment, the
// native dependencies (`blocked_by`), the check runs of the heads, the
// nightly runs, VERSION, the tags and the retrospectives. The core
// `buildQueue` is a pure function of that data (same data, same list; the
// issue number is the last tie-break); fetching is a thin layer around it.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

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
}

export interface Nightly {
  workflow: string;
  conclusion: 'success' | 'failure' | 'none';
  url: string;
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
}

export type Stage = 0 | 1 | 2 | 3 | 4;

export interface Entry {
  kind: 'issue' | 'nightly' | 'security-pull' | 'renovate' | 'retro';
  number: number | null;
  title: string;
  stage: Stage;
  reason: string;
  /** What the entries of a stage are sorted by: the date of „Geklärt“, else of creation. */
  date: string;
  domains: string[];
}

export interface Blocked {
  number: number;
  title: string;
  reasons: string[];
}

export interface Bundle {
  domain: string;
  numbers: number[];
}

export type PullStatus =
  | 'draft'
  | 'conflict'
  | 'ci red'
  | 'ci pending'
  | 'behind main'
  | 'no ci'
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

export interface Queue {
  /** tag: a release is being tagged, wait; build: take the next entry; idle: nothing may be built; release: no issue is ready or taken. */
  phase: 'tag' | 'build' | 'idle' | 'release';
  next: Entry | null;
  buildable: Entry[];
  blocked: Blocked[];
  bundles: Bundle[];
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
  };
  nightly: Nightly[];
  idle: string[];
}

/** Up to four own pull requests may be open at a time (owner, 2026-11-16). */
export const OWN_PULL_LIMIT = 4;

/** At most two subagents build at the same time (owner, 2026-11-16). */
export const BUILDER_LIMIT = 2;

/** Days after „Geklärt“ from which a `ready` issue without a pull request is stale (#697). */
const STALE_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every release tag from this version on needs its retrospective (owner, 2026-11-22). */
const FIRST_RETRO = '26.11.25';

/** The domain labels, in the order the loop looked them up (the bundling rule). */
const DOMAINS = [
  'delivery',
  'architecture',
  'security',
  'performance',
  'gameplay',
  'social',
  'ui',
] as const;

/** Infrastructure comes first when issues are clarified (CI, release, security, operation). */
const INFRASTRUCTURE = ['domain:security', 'domain:delivery'];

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

const hasLabel = (issue: Issue, label: string): boolean =>
  issue.labels.includes(label);

const domainsOf = (issue: Issue): string[] =>
  issue.labels
    .filter((label) => label.startsWith('domain:'))
    .map((label) => label.slice('domain:'.length))
    .sort();

const isMigration = (issue: Issue): boolean =>
  hasLabel(issue, 'migration') || /\bmigration\b/i.test(issue.title);

/** The stage of an issue by its labels, or null when it is no candidate. */
function stageOf(issue: Issue): { stage: Stage; reason: string } | null {
  if (hasLabel(issue, 'blocks-ci')) return { stage: 1, reason: 'blocks-ci' };
  if (hasLabel(issue, 'bug') && hasLabel(issue, 'domain:security'))
    return { stage: 1, reason: 'security bug' };
  if (hasLabel(issue, 'prio:hoch')) return { stage: 2, reason: 'prio:hoch' };
  if (hasLabel(issue, 'prio:niedrig'))
    return { stage: 4, reason: 'prio:niedrig' };
  if (hasLabel(issue, 'ready')) return { stage: 3, reason: 'ready, Geklärt' };
  return null;
}

const isOwn = (pull: Pull): boolean => pull.branch.startsWith('claude/');
const isRenovate = (pull: Pull): boolean => pull.author === 'renovate[bot]';

/** A design study (`docs/design`) does not count toward the limit of open pull requests (owner, 2026-11-16). */
const isDesignStudy = (pull: Pull): boolean =>
  /design stud|^docs:/i.test(pull.title);

const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const compareNumbers = (left: number, right: number): number => left - right;

/** The numbers an own pull request names: its description, its title and its branch. */
function namedBy(pull: Pull): number[] {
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
function takenBy(pulls: readonly Pull[]): Map<number, number[]> {
  const taken = new Map<number, number[]>();
  for (const pull of [...pulls].sort(
    (left, right) => left.number - right.number,
  ))
    for (const number of namedBy(pull))
      taken.set(number, [...(taken.get(number) ?? []), pull.number]);
  return taken;
}

/** The kind of an update: patch, minor, major, or digest when a version is no number. */
export function updateKind(from: string, target: string): UpdateKind {
  const parse = (version: string): number[] | null => {
    const found = /^[\^~v>=<\s]*(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version);
    return found
      ? [Number(found[1]), Number(found[2] ?? 0), Number(found[3] ?? 0)]
      : null;
  };
  const before = parse(from);
  const after = parse(target);
  if (!before || !after) return 'digest';
  if (before[0] !== after[0]) return 'major';
  if (before[1] !== after[1]) return 'minor';
  return before[2] === after[2] ? 'digest' : 'patch';
}

/** A major update and a minor one below 1.0 wait for the owner. */
function waitsForOwner(pull: Pull, kind: UpdateKind): boolean {
  const major = Number(/(\d+)/.exec(pull.update?.from ?? '1')?.[1] ?? 1);
  return kind === 'major' || (kind === 'minor' && major < 1);
}

/** What the loop does with a Renovate pull request (the rules of the former step 1). */
function renovateLine(pull: Pull): RenovateLine {
  const kind = pull.update
    ? updateKind(pull.update.from, pull.update.to)
    : 'digest';
  let action: RenovateAction = 'wait';
  if (pull.security && pull.ciGate === 'failure') action = 'repair';
  else if (waitsForOwner(pull, kind)) action = 'owner';
  else if (pull.ciGate === 'failure') action = 'skip: red';
  else if (pull.state === 'behind') action = 'rebase';
  else if (pull.ciGate === 'success') action = 'merge';
  return { number: pull.number, title: pull.title, kind, action };
}

const ACTION_RANK: Record<RenovateAction, number> = {
  merge: 0,
  rebase: 1,
  wait: 2,
  owner: 3,
  repair: 4,
  'skip: red': 5,
};

function renovateSection(pulls: readonly Pull[]): RenovateLine[] {
  const created = new Map(pulls.map((pull) => [pull.number, pull.createdAt]));
  return pulls
    .filter(isRenovate)
    .map(renovateLine)
    .sort(
      (left, right) =>
        ACTION_RANK[left.action] - ACTION_RANK[right.action] ||
        compareText(created.get(left.number)!, created.get(right.number)!) ||
        left.number - right.number,
    );
}

function pullStatus(pull: Pull): PullStatus {
  if (isDesignStudy(pull)) return 'design study';
  if (pull.draft) return 'draft';
  if (pull.state === 'dirty') return 'conflict';
  if (pull.ciGate === 'failure') return 'ci red';
  if (pull.ciGate === 'pending') return 'ci pending';
  if (pull.state === 'behind') return 'behind main';
  return pull.ciGate === 'none' ? 'no ci' : 'ready to merge';
}

/** The own pull requests, the limit, and the next one to merge (the oldest that is ready). */
function pullSection(pulls: readonly Pull[]): Queue['pulls'] {
  const claude = pulls
    .filter(isOwn)
    .sort((left, right) => left.number - right.number);
  const counted = claude.filter((pull) => !isDesignStudy(pull));
  const ready = claude
    .filter((pull) => pullStatus(pull) === 'ready to merge')
    .sort(
      (left, right) =>
        compareText(left.createdAt, right.createdAt) ||
        left.number - right.number,
    );
  return {
    owned: counted.length,
    limit: OWN_PULL_LIMIT,
    room: counted.length < OWN_PULL_LIMIT,
    next: ready[0]?.number ?? null,
    lines: claude.map((pull) => ({
      number: pull.number,
      title: pull.title,
      status: pullStatus(pull),
    })),
  };
}

function buildersOf(issues: readonly Issue[]): Queue['builders'] {
  const active = issues.filter((issue) =>
    hasLabel(issue, 'in progress'),
  ).length;
  return {
    active,
    limit: BUILDER_LIMIT,
    free: Math.max(0, BUILDER_LIMIT - active),
  };
}

/** The reasons an issue may not be built now, in a fixed order. */
function reasonsOf(
  issue: Issue,
  stage: Stage,
  taken: ReadonlyMap<number, number[]>,
): string[] {
  const reasons: string[] = [];
  for (const label of ['frage-owner', 'in progress', 'in review'])
    if (hasLabel(issue, label)) reasons.push(label);
  for (const blocker of [...issue.blockedBy].sort(compareNumbers))
    reasons.push(`blocked by #${blocker}`);
  // A failing CI and a security bug are their own reason to start [V].
  if (stage > 1 && issue.geklaert === null) reasons.push('no Geklärt');
  for (const number of taken.get(issue.number) ?? [])
    reasons.push(`pull request #${number}`);
  return reasons;
}

/** The entries of the issues, and the issues that may not be built with the reasons. */
function issueEntries(
  issues: readonly Issue[],
  taken: ReadonlyMap<number, number[]>,
): { entries: Entry[]; blocked: Blocked[] } {
  const entries: Entry[] = [];
  const blocked: Blocked[] = [];
  for (const issue of issues) {
    const found = stageOf(issue);
    if (!found) continue;
    const reasons = reasonsOf(issue, found.stage, taken);
    if (reasons.length) {
      blocked.push({ number: issue.number, title: issue.title, reasons });
      continue;
    }
    entries.push({
      kind: 'issue',
      number: issue.number,
      title: issue.title,
      stage: found.stage,
      reason: found.reason,
      date: issue.geklaert ?? issue.createdAt,
      domains: domainsOf(issue),
    });
  }
  blocked.sort((left, right) => left.number - right.number);
  return { entries, blocked };
}

/** A red nightly run is the first work, unless a blocks-ci issue stands for it. */
function nightlyEntries(data: Snapshot): Entry[] {
  if (data.issues.some((issue) => hasLabel(issue, 'blocks-ci'))) return [];
  return data.nightly
    .filter((night) => night.conclusion === 'failure')
    .map((night) => ({
      kind: 'nightly',
      number: null,
      title: `Nightly run red: ${night.workflow} (${night.url})`,
      stage: 1,
      reason: 'nightly failure',
      date: data.moment,
      domains: [],
    }));
}

/** The parts of a version like 26.11.32 as numbers, for the comparison. */
const versionParts = (version: string): number[] =>
  version.split('.').map((part) => Number(part));

function compareVersions(left: string, right: string): number {
  const first = versionParts(left);
  const second = versionParts(right);
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const dashed = (version: string): string => version.replaceAll('.', '-');

/** Whether an open pull request writes the retrospective of a version. */
function writesRetro(pulls: readonly Pull[], version: string): boolean {
  return pulls.some(
    (pull) =>
      /retro/i.test(`${pull.branch} ${pull.title}`) &&
      [pull.branch, pull.title].some(
        (text) => text.includes(version) || text.includes(dashed(version)),
      ),
  );
}

/** The tags from 26.11.25 on without a retrospective on main or in an open pull request, oldest first. */
function missingRetros(data: Snapshot): string[] {
  return [...data.release.tags]
    .filter((version) => compareVersions(version, FIRST_RETRO) >= 0)
    .sort(compareVersions)
    .filter(
      (version) =>
        !data.release.retroFiles.some((name) =>
          name.includes(`-retro-${dashed(version)}`),
        ) && !writesRetro(data.pulls, version),
    );
}

function retroEntries(missing: readonly string[]): Entry[] {
  return missing.map((version) => ({
    kind: 'retro',
    number: null,
    title: `Write the retrospective of ${version} (okf/log/<date>-retro-${dashed(version)}.md)`,
    stage: 0,
    reason: 'retrospective',
    date: versionParts(version)
      .map((part) => String(part).padStart(4, '0'))
      .join('.'),
    domains: [],
  }));
}

/** A red security update is a first-stage entry; an update the loop may bring on is a last-stage one. */
function renovateEntries(pulls: readonly Pull[]): Entry[] {
  const entries: Entry[] = [];
  for (const pull of pulls.filter(isRenovate)) {
    const line = renovateLine(pull);
    const common = {
      number: pull.number,
      title: pull.title,
      date: pull.createdAt,
      domains: [],
    };
    if (line.action === 'repair')
      entries.push({
        ...common,
        kind: 'security-pull',
        stage: 1,
        reason: 'red security update',
      });
    else if (!pull.security && ['merge', 'rebase'].includes(line.action))
      entries.push({
        ...common,
        kind: 'renovate',
        stage: 4,
        reason: `renovate ${line.kind}`,
      });
  }
  return entries;
}

/** Within a stage: the entries of the first kind come first, then by the date, then by the number. */
function rankOf(entry: Entry): number {
  if (entry.stage === 1)
    return entry.kind === 'issue' && entry.reason !== 'blocks-ci' ? 1 : 0;
  return entry.kind === 'renovate' ? 1 : 0;
}

function orderEntries(entries: readonly Entry[]): Entry[] {
  return [...entries].sort(
    (left, right) =>
      left.stage - right.stage ||
      rankOf(left) - rankOf(right) ||
      compareText(left.date, right.date) ||
      (left.number ?? 0) - (right.number ?? 0),
  );
}

/** Bundles of the first stage with entries by their domains, never a migration. */
function bundlesOf(
  entries: readonly Entry[],
  issues: readonly Issue[],
): Bundle[] {
  const first = entries[0]?.stage;
  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  const bundled = entries.filter(
    (entry) =>
      entry.stage === first &&
      entry.kind === 'issue' &&
      !isMigration(byNumber.get(entry.number!)!),
  );
  const bundles: Bundle[] = [];
  for (const domain of DOMAINS) {
    const numbers = bundled
      .filter((entry) => entry.domains.includes(domain))
      .map((entry) => entry.number!);
    if (numbers.length > 1) bundles.push({ domain, numbers });
  }
  return bundles;
}

/** The ready issues without „Geklärt“, infrastructure first, then the lowest number. */
function clarifyList(issues: readonly Issue[]): number[] {
  const infrastructure = (issue: Issue): number =>
    INFRASTRUCTURE.some((label) => hasLabel(issue, label)) ? 0 : 1;
  return issues
    .filter(
      (issue) =>
        hasLabel(issue, 'ready') &&
        !hasLabel(issue, 'frage-owner') &&
        issue.geklaert === null,
    )
    .sort(
      (left, right) =>
        infrastructure(left) - infrastructure(right) ||
        left.number - right.number,
    )
    .map((issue) => issue.number);
}

function questionList(issues: readonly Issue[]): Queue['questions'] {
  return issues
    .filter((issue) => hasLabel(issue, 'frage-owner'))
    .sort((left, right) => left.number - right.number)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      start: issue.question ?? '',
    }));
}

/** Ready for three days since „Geklärt“ without a pull request; pull requests of closed issues. */
function staleSection(
  data: Snapshot,
  taken: ReadonlyMap<number, number[]>,
): Queue['stale'] {
  const moment = Date.parse(data.moment);
  const closed = new Set(data.closed);
  return {
    issues: data.issues
      .filter(
        (issue) =>
          hasLabel(issue, 'ready') &&
          !hasLabel(issue, 'frage-owner') &&
          issue.geklaert !== null &&
          !taken.has(issue.number) &&
          moment - Date.parse(issue.geklaert) >= STALE_DAYS * DAY_MS,
      )
      .map((issue) => ({
        number: issue.number,
        days: Math.floor((moment - Date.parse(issue.geklaert!)) / DAY_MS),
      }))
      .sort((left, right) => left.number - right.number),
    pulls: data.pulls
      .filter(
        (pull) =>
          pull.closes.length > 0 &&
          pull.closes.every((number) => closed.has(number)),
      )
      .map((pull) => ({ number: pull.number, closes: [...pull.closes] }))
      .sort((left, right) => left.number - right.number),
  };
}

function phaseOf(
  awaitingTag: boolean,
  buildable: readonly Entry[],
  issues: readonly Issue[],
): Queue['phase'] {
  if (awaitingTag) return 'tag';
  if (buildable.length) return 'build';
  const taking = issues.some((issue) =>
    ['ready', 'in progress', 'in review'].some((label) =>
      hasLabel(issue, label),
    ),
  );
  return taking ? 'idle' : 'release';
}

/** The order of the work, from the data of GitHub. A pure function. */
export function buildQueue(data: Snapshot): Queue {
  const taken = takenBy(data.pulls);
  const { entries, blocked } = issueEntries(data.issues, taken);
  const retros = missingRetros(data);
  const version = data.release.version;
  // A release is being tagged: nothing before the tag (VERSION on main has none yet).
  const awaitingTag = version !== null && !data.release.tags.includes(version);
  const buildable = awaitingTag
    ? []
    : orderEntries([
        ...entries,
        ...nightlyEntries(data),
        ...retroEntries(retros),
        ...renovateEntries(data.pulls),
      ]);
  return {
    phase: phaseOf(awaitingTag, buildable, data.issues),
    next: buildable[0] ?? null,
    buildable,
    blocked,
    bundles: bundlesOf(buildable, data.issues),
    toClarify: clarifyList(data.issues),
    releasePull: data.releasePull,
    release: { version, missingRetros: retros },
    pulls: pullSection(data.pulls),
    builders: buildersOf(data.issues),
    renovate: renovateSection(data.pulls),
    questions: questionList(data.issues),
    stale: staleSection(data, taken),
    nightly: [...data.nightly],
    idle: [...IDLE_TOPICS],
  };
}

const numberText = (entry: { number: number | null }): string =>
  entry.number === null ? '' : `#${entry.number} `;

const numbersText = (numbers: readonly number[]): string =>
  numbers.map((number) => `#${number}`).join(', ');

/** A section of the Markdown: its heading, its rows, and a line for no rows. */
function section(
  title: string,
  rows: readonly string[],
  empty: string,
): string[] {
  return ['', `## ${title}`, '', ...(rows.length ? rows : [empty])];
}

function headerLines(queue: Queue): string[] {
  const next =
    queue.phase === 'tag'
      ? `Next: wait for the tag of ${queue.release.version} (tag.yml tags it after the green push run; if that run or the tag workflow failed, treat it as red CI)`
      : queue.next
        ? `Next: ${numberText(queue.next)}${queue.next.title} (stage ${queue.next.stage}: ${queue.next.reason})`
        : 'Next: nothing to build';
  const release = queue.releasePull
    ? ' (a release pull request is open: tell the owner, wait)'
    : ' (no release pull request: ask the owner whether to release or plan)';
  return [
    '# Loop queue',
    '',
    next,
    '',
    `Phase: ${queue.phase}${queue.phase === 'release' ? release : ''}`,
  ];
}

function pullLines(queue: Queue): string[] {
  const { pulls, builders } = queue;
  const room = pulls.room ? ' (room for one more)' : ' (no room)';
  const next = pulls.next === null ? 'none' : `#${pulls.next}`;
  const free = builders.free
    ? `, ${builders.free} free: start the next entry`
    : ', none free';
  return [
    `Own pull requests: ${pulls.owned} of ${pulls.limit}${room}, design studies not counted; next to merge: ${next}`,
    `Builders: ${builders.active} of ${builders.limit} (issues in progress)${free}`,
    ...pulls.lines.map(
      (line) => `- #${line.number} ${line.title}: ${line.status}`,
    ),
  ];
}

function staleLines(queue: Queue): string[] {
  return [
    ...queue.stale.issues.map(
      (item) =>
        `- #${item.number}: ready for ${item.days} days since Geklärt, no pull request`,
    ),
    ...queue.stale.pulls.map(
      (item) =>
        `- pull request #${item.number}: closes ${numbersText(item.closes)}, all closed already`,
    ),
  ];
}

/** The order, what is not buildable and what to clarify first. */
function orderLines(queue: Queue): string[] {
  const lines = [
    ...section(
      'Order',
      queue.buildable.map(
        (entry, index) =>
          `${index + 1}. stage ${entry.stage} ${numberText(entry)}${entry.title} (${entry.reason})`,
      ),
      'Nothing is buildable.',
    ),
    ...section(
      'Not buildable',
      queue.blocked.map(
        (item) => `- #${item.number} ${item.title}: ${item.reasons.join(', ')}`,
      ),
      'None.',
    ),
  ];
  if (queue.toClarify.length)
    lines.push(
      '',
      `To clarify first (ready without Geklärt, infrastructure first): ${numbersText(queue.toClarify)}`,
    );
  return lines;
}

/** The bundles, the pull request queue and Renovate. */
function queueLines(queue: Queue): string[] {
  return [
    ...section(
      'Bundles',
      queue.bundles.map(
        (bundle) => `- ${bundle.domain}: ${numbersText(bundle.numbers)}`,
      ),
      'No suggestion.',
    ),
    ...section('Pull requests', pullLines(queue), 'None.'),
    ...section(
      'Renovate',
      queue.renovate.map(
        (line) =>
          `- #${line.number} ${line.title}: ${line.kind}, ${line.action}`,
      ),
      'None.',
    ),
  ];
}

/** The open questions, the stale items, the nightly runs and the idle work. */
function watchLines(queue: Queue): string[] {
  return [
    ...section(
      'Open owner questions',
      queue.questions.map(
        (item) =>
          `- #${item.number} ${item.title}: ${item.start || '(no question found in the body)'}`,
      ),
      'None.',
    ),
    ...section('Stale', staleLines(queue), 'None.'),
    ...section(
      'Nightly runs',
      queue.nightly.map(
        (night) =>
          `- ${night.workflow}: ${night.conclusion}${night.url ? ` ${night.url}` : ''}`,
      ),
      'No data.',
    ),
    ...section(
      'Idle work',
      queue.idle.map((topic, index) => `${index + 1}. ${topic}`),
      'None.',
    ),
  ];
}

/** The Markdown of the list, for reading. */
export function renderMarkdown(queue: Queue): string {
  const lines = [
    ...headerLines(queue),
    ...orderLines(queue),
    ...queueLines(queue),
    ...watchLines(queue),
  ];
  return `${lines.join('\n')}\n`;
}

/** One call of the REST API: the parsed answer. */
export type RestApi = (path: string) => Promise<unknown>;

const execFileAsync = promisify(execFile);

/** The REST API through gh (GH_TOKEN). */
export const ghApi: RestApi = async (path) =>
  JSON.parse(
    (
      await execFileAsync('gh', ['api', '--method', 'GET', path], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
    ).stdout,
  );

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

/** The date of the first comment that starts with „Geklärt“. */
async function geklaertOf(
  github: RestApi,
  base: string,
  number: number,
): Promise<string | null> {
  const comments = (await github(
    `${base}/issues/${number}/comments?per_page=100`,
  )) as { body: string; created_at: string }[];
  const found = comments.find((comment) =>
    comment.body.trimStart().startsWith('Geklärt'),
  );
  return found?.created_at ?? null;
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
  };
  const empty = { ...fields, geklaert: null, blockedBy: [], question: null };
  const candidate = stageOf(empty) !== null;
  const taken = ['frage-owner', 'in progress', 'in review'].some((label) =>
    labels.includes(label),
  );
  const [geklaert, blockedBy] = await Promise.all([
    candidate && record.comments > 0
      ? geklaertOf(github, base, record.number)
      : Promise.resolve(null),
    candidate && !taken
      ? blockersOf(github, base, record.number)
      : Promise.resolve([]),
  ]);
  const question = labels.includes('frage-owner')
    ? questionOf(record.body ?? '')
    : null;
  return { ...fields, geklaert, blockedBy, question };
}

/** The result of the check run „CI Gate“ among the check runs of a head. */
function ciGateOf(
  checks: { name: string; status: string; conclusion: string | null }[],
): Pull['ciGate'] {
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
  };
}

async function fetchPull(
  github: RestApi,
  base: string,
  number: number,
): Promise<Pull> {
  const full = (await github(`${base}/pulls/${number}`)) as PullDetail;
  const checks = (await github(
    `${base}/commits/${full.head.sha}/check-runs?per_page=100`,
  )) as {
    check_runs: { name: string; status: string; conclusion: string | null }[];
  };
  return pullOf(full, ciGateOf(checks.check_runs));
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
): Promise<Snapshot> {
  const base = `repos/${repo}`;
  const [records, listed, nightly, release] = await Promise.all([
    pages<IssueRecord>(github, `${base}/issues?state=open&per_page=100`),
    pages<{ number: number }>(github, `${base}/pulls?state=open&per_page=100`),
    inParallel(NIGHTLY, (workflow) => fetchNightly(github, base, workflow)),
    fetchRelease(github, base),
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
  };
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
    encoding: 'utf8',
  }).trim();
  const repo = process.env.GITHUB_REPOSITORY ?? repoOf(remote);
  const queue = buildQueue(
    await fetchSnapshot(ghApi, repo, new Date().toISOString()),
  );
  process.stdout.write(
    args.includes('--json')
      ? `${JSON.stringify(queue, null, 2)}\n`
      : renderMarkdown(queue),
  );
  return 0;
}

if (import.meta.main)
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
