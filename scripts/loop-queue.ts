// The order of the work of the release loop as a script (#697; owner,
// 2026-12-03): "you plan with me, the loop gets the order of the issues from a
// script, and what does not fit goes into the script". The loop runs
// `pnpm loop:queue --json` and implements the packages it names; a wrong order
// is a change of this file with a test (src/test/loop-queue.test.ts and
// loop-packages.test.ts), never a rule in .claude/loop.md.
//
//   pnpm loop:queue            Markdown for reading
//   pnpm loop:queue --json     the terse list for the loop: the packages and the pull request queue
//
// The core `buildQueue` is a pure function of the data of GitHub (same data,
// same list; the issue number is the last tie-break). `loop-github.ts` reads
// the data (REST through `gh api` only), `loop-packages.ts` cuts the packages,
// `loop-context.ts` writes their context packs.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ghApi, fetchSnapshot, repoOf } from './loop-github.ts';
import { PACK_FOLDER, packagesOf } from './loop-packages.ts';
import { readGates, withContexts, writeContexts } from './loop-context.ts';
import {
  BUILDER_LIMIT,
  compareNumbers,
  compareText,
  domainsOf,
  hasLabel,
  inheritedLabels,
  isDesignStudy,
  isOwn,
  isRenovate,
  IDLE_TOPICS,
  NO_FAMILY,
  numbersText,
  OWN_PULL_LIMIT,
  PACKAGE_LIMIT,
  pullStatus,
  stageOf,
  takenBy,
} from './loop-model.ts';
import type {
  Blocked,
  Entry,
  Issue,
  Package,
  Pull,
  Queue,
  RenovateAction,
  RenovateLine,
  Snapshot,
  Stage,
  UpdateKind,
} from './loop-model.ts';

/** Days after „Geklärt“ from which a `ready` issue without a pull request is stale (#697). */
const STALE_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every release tag from this version on needs its retrospective (owner, 2026-11-22). */
const FIRST_RETRO = '26.11.25';

/** Infrastructure comes first when issues are clarified (CI, release, security, operation). */
const INFRASTRUCTURE = ['domain:security', 'domain:delivery'];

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

/** The builders: the issues `in progress`, a stale label (round 4) not counted. */
function buildersOf(
  issues: readonly Issue[],
  stale: readonly { number: number }[],
): Queue['builders'] {
  const forgotten = new Set(stale.map((item) => item.number));
  const active = issues.filter(
    (issue) => hasLabel(issue, 'in progress') && !forgotten.has(issue.number),
  ).length;
  return {
    active,
    limit: BUILDER_LIMIT,
    free: Math.max(0, BUILDER_LIMIT - active),
  };
}

/** A failing CI and a security bug are their own reason to start [V]; so is a follow-up (round 4). */
function needsGeklaert(issue: Issue, stage: Stage): boolean {
  return stage > 1 && issue.geklaert === null && !hasLabel(issue, 'follow-up');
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
  const open = issue.children
    .filter((child) => !child.closed)
    .map((child) => child.number)
    .sort(compareNumbers);
  // A parent is its own last package: it waits for all its children.
  if (open.length) reasons.push(`children open: ${numbersText(open)}`);
  if (needsGeklaert(issue, stage)) reasons.push('no Geklärt');
  for (const number of taken.get(issue.number) ?? [])
    reasons.push(`pull request #${number}`);
  return reasons;
}

/** A child without a priority of its own takes the priority of its parent (owner, 2026-12-03). */
function inheritingPriority(issues: readonly Issue[]): Issue[] {
  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  return issues.map((issue) => {
    const parent = byNumber.get(issue.parent ?? 0);
    return parent
      ? { ...issue, labels: inheritedLabels(issue.labels, parent.labels) }
      : issue;
  });
}

/** The parents with a child that is merged (closed) or in progress: what was started comes first. */
function startedParents(
  issues: readonly Issue[],
  taken: ReadonlyMap<number, number[]>,
): Set<number> {
  const started = new Set<number>();
  for (const issue of issues) {
    const busy =
      hasLabel(issue, 'in progress') ||
      hasLabel(issue, 'in review') ||
      taken.has(issue.number);
    if (issue.parent !== null && busy) started.add(issue.parent);
    if (issue.children.some((child) => child.closed)) started.add(issue.number);
  }
  return started;
}

/** The entries of the issues, and the issues that may not be built with the reasons. */
function issueEntries(
  issues: readonly Issue[],
  taken: ReadonlyMap<number, number[]>,
): { entries: Entry[]; blocked: Blocked[] } {
  const entries: Entry[] = [];
  const blocked: Blocked[] = [];
  const started = startedParents(issues, taken);
  for (const issue of inheritingPriority(issues)) {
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
      key: String(issue.number),
      title: issue.title,
      stage: found.stage,
      reason: found.reason,
      date: issue.geklaert ?? issue.createdAt,
      domains: domainsOf(issue),
      parent: issue.parent,
      started: issue.parent !== null && started.has(issue.parent),
      closing: issue.children.length > 0,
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
      key: night.workflow,
      title: `Nightly run red: ${night.workflow} (${night.url})`,
      stage: 1,
      reason: 'nightly failure',
      date: data.moment,
      domains: [],
      ...NO_FAMILY,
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
    key: dashed(version),
    title: `Write the retrospective of ${version} (okf/log/<date>-retro-${dashed(version)}.md)`,
    stage: 0,
    reason: 'retrospective',
    date: versionParts(version)
      .map((part) => String(part).padStart(4, '0'))
      .join('.'),
    domains: [],
    ...NO_FAMILY,
  }));
}

/** What the loop does with a security update of Renovate by its action: every one that needs work is a first-stage entry (round 2). */
const SECURITY_REASON: Partial<Record<RenovateAction, string>> = {
  repair: 'red security update',
  rebase: 'security update to rebase',
  merge: 'green security update',
};

/** A security update that needs work is a first-stage entry; an ordinary update the loop may bring on is a last-stage one. */
function renovateEntries(pulls: readonly Pull[]): Entry[] {
  const entries: Entry[] = [];
  for (const pull of pulls.filter(isRenovate)) {
    const line = renovateLine(pull);
    const common = {
      number: pull.number,
      key: String(pull.number),
      title: pull.title,
      date: pull.createdAt,
      domains: [],
      ...NO_FAMILY,
    };
    const security = SECURITY_REASON[line.action];
    if (pull.security && security)
      entries.push({
        ...common,
        kind: 'security-pull',
        stage: 1,
        reason: security,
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

/** Within a stage: blocks-ci and the red updates, then security bugs; later stages: started parents, the others, Renovate. */
function rankOf(entry: Entry): number {
  if (entry.stage === 1)
    return entry.kind === 'issue' && entry.reason !== 'blocks-ci' ? 1 : 0;
  if (entry.kind === 'renovate') return 2;
  return entry.started ? 0 : 1;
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

/** The ready issues without „Geklärt“, infrastructure first, then the lowest number. */
function clarifyList(issues: readonly Issue[]): number[] {
  const infrastructure = (issue: Issue): number =>
    INFRASTRUCTURE.some((label) => hasLabel(issue, label)) ? 0 : 1;
  return issues
    .filter(
      (issue) =>
        hasLabel(issue, 'ready') &&
        !hasLabel(issue, 'frage-owner') &&
        !hasLabel(issue, 'follow-up') &&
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
/** Whether an issue has a branch `claude/…-<n>` or an open pull request that names it. */
function hasWork(
  issue: Issue,
  taken: ReadonlyMap<number, number[]>,
  branches: readonly string[],
): boolean {
  return (
    taken.has(issue.number) ||
    branches.some((name) => name.endsWith(`-${issue.number}`))
  );
}

/** `in progress` for three days or more without a branch or a pull request (owner, 2026-12-03, round 4). */
function staleProgress(
  data: Snapshot,
  taken: ReadonlyMap<number, number[]>,
): Queue['stale']['progress'] {
  const moment = Date.parse(data.moment);
  return data.issues
    .filter(
      (issue) =>
        hasLabel(issue, 'in progress') &&
        issue.progressSince !== null &&
        !hasWork(issue, taken, data.branches) &&
        moment - Date.parse(issue.progressSince) >= STALE_DAYS * DAY_MS,
    )
    .map((issue) => ({
      number: issue.number,
      days: Math.floor((moment - Date.parse(issue.progressSince!)) / DAY_MS),
    }))
    .sort((left, right) => left.number - right.number);
}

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
          !isDesignStudy(pull) &&
          pull.closes.length > 0 &&
          pull.closes.every((number) => closed.has(number)),
      )
      .map((pull) => ({ number: pull.number, closes: [...pull.closes] }))
      .sort((left, right) => left.number - right.number),
    progress: staleProgress(data, taken),
  };
}

function phaseOf(
  awaitingTag: boolean,
  packages: readonly Package[],
  issues: readonly Issue[],
): Queue['phase'] {
  if (awaitingTag) return 'tag';
  if (packages.length) return 'build';
  const taking = issues.some((issue) =>
    ['ready', 'in progress', 'in review'].some((label) =>
      hasLabel(issue, label),
    ),
  );
  return taking ? 'idle' : 'release';
}

/** The order of the work and the packages, from the data of GitHub. A pure function. */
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
  const { packages, contexts } = withContexts(
    awaitingTag ? [] : packagesOf(buildable, data.pulls),
    data,
  );
  const stale = staleSection(data, taken);
  return {
    phase: phaseOf(awaitingTag, packages, data.issues),
    next: buildable[0] ?? null,
    buildable,
    packages,
    contexts,
    blocked,
    toClarify: clarifyList(data.issues),
    releasePull: data.releasePull,
    release: { version, missingRetros: retros },
    pulls: pullSection(data.pulls),
    builders: buildersOf(data.issues, stale.progress),
    renovate: renovateSection(data.pulls),
    questions: questionList(data.issues),
    stale,
    nightly: [...data.nightly],
    idle: [...IDLE_TOPICS],
  };
}

/** What the loop reads with `--json`: the packages and the pull request queue, no more. */
export interface Terse {
  phase: Queue['phase'];
  packages: Package[];
  pulls: Queue['pulls'];
  builders: Queue['builders'];
  releasePull: boolean;
  release: Queue['release'];
  toClarify: number[];
  questions: Queue['questions'];
  stale: Queue['stale'];
  /** The topics of idle work, only while the phase is idle. */
  idle: string[];
}

export function terseOf(queue: Queue): Terse {
  return {
    phase: queue.phase,
    packages: queue.packages,
    pulls: queue.pulls,
    builders: queue.builders,
    releasePull: queue.releasePull,
    release: queue.release,
    toClarify: queue.toClarify,
    questions: queue.questions,
    stale: queue.stale,
    idle: queue.phase === 'idle' ? queue.idle : [],
  };
}

/** A section of the Markdown: its heading, its rows, and a line for no rows. */
function section(
  title: string,
  rows: readonly string[],
  empty: string,
): string[] {
  return ['', `## ${title}`, '', ...(rows.length ? rows : [empty])];
}

/** One line for what a package is: an existing pull request, a new branch or the Renovate pull requests. */
function packageTarget(work: Package): string {
  if (work.kind === 'pull')
    return `pull request #${work.pull} (${work.branch})`;
  if (work.kind === 'renovate') return `Renovate ${numbersText(work.pulls)}`;
  return `new branch ${work.branch}`;
}

function packageLines(queue: Queue): string[] {
  return queue.packages.flatMap((work, index) => [
    `${index + 1}. **${work.name}**: ${packageTarget(work)}${work.issues.length ? `, Closes ${numbersText(work.issues)}` : ''}`,
    `   - rank: ${work.stage === null ? 'finish it first' : `stage ${work.stage}`}, ${work.reason}`,
    `   - note: ${work.note}`,
    `   - context pack: ${work.pack} (about ${work.tokens} tokens)${work.warning ? `, WARNING: ${work.warning}` : ''}`,
  ]);
}

function headerLines(queue: Queue): string[] {
  const first = queue.packages[0];
  const next =
    queue.phase === 'tag'
      ? `Next: wait for the tag of ${queue.release.version} (tag.yml tags it after the green push run; if that run or the tag workflow failed, treat it as red CI)`
      : first
        ? `Next: package ${first.name} (${first.reason})`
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
    ? `, ${builders.free} free: start the next package`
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
    ...queue.stale.progress.map(
      (item) =>
        `- #${item.number}: \`in progress\` for ${item.days} days, no branch and no pull request (not counted as a builder)`,
    ),
  ];
}

/** The packages, what is not buildable and what to clarify first. */
function orderLines(queue: Queue): string[] {
  const lines = [
    ...section(
      `Packages (at most ${PACKAGE_LIMIT})`,
      packageLines(queue),
      'No package.',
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

/** The pull request queue and Renovate. */
function queueLines(queue: Queue): string[] {
  return [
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

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
    encoding: 'utf8',
  }).trim();
  const repo = process.env.GITHUB_REPOSITORY ?? repoOf(remote);
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  }).trim();
  const queue = buildQueue(
    await fetchSnapshot(ghApi, repo, new Date().toISOString(), readGates(root)),
  );
  writeContexts(join(root, PACK_FOLDER), queue.contexts);
  for (const work of queue.packages)
    if (work.warning)
      console.error(`warning: package ${work.name}: ${work.warning}`);
  process.stdout.write(
    args.includes('--json')
      ? `${JSON.stringify(terseOf(queue), null, 2)}\n`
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
