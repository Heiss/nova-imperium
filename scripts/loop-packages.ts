// The work packages of the release loop (#697, Geklärt rounds 2 and 3; owner,
// 2026-12-03): at most three, each one pull request. The packages of stage 1
// (blocks-ci, a security bug, a red nightly run, a red security update) come
// first, even at the limit of four own pull requests, which they may exceed
// (#710, owner, 2026-12-03); then the existing own pull requests, so that they
// get finished; any other new package is proposed only while fewer than four
// own pull requests are open; Renovate updates are packages too (a red
// security update on stage 1, the ordinary updates in one package on the last
// stage). A pure function of the ordered entries and the
// pull requests, so every rule has a fixture in src/test/loop-packages.test.ts.
import {
  BUNDLE_LIMIT,
  compareNumbers,
  compareText,
  DOMAINS,
  isDesignStudy,
  isOwn,
  namedBy,
  OWN_PULL_LIMIT,
  PACKAGE_LIMIT,
  pullStatus,
} from './loop-model.ts';
import type { Entry, Package, Pull, PullStatus } from './loop-model.ts';

/** The folder of the context packs, gitignored. */
export const PACK_FOLDER = '.loop/context';

/** What an own pull request needs by its status; one that waits for CI or for the merge needs no work. */
const PULL_ACTION: Partial<Record<PullStatus, string>> = {
  draft: 'finish it and mark it ready for review',
  conflict: 'resolve the conflict with main',
  'ci red': 'repair the red CI',
  'behind main': 'bring it up to date with main',
  'no ci': 'start its CI',
};

/** The words of a title as a short branch name: lower case, letters and digits, at most four words. */
export function slugOf(text: string): string {
  const words = text
    .normalize('NFKD')
    .replaceAll(/\p{M}+/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word.length > 0)
    .slice(0, 4);
  let slug = words.join('-').slice(0, 40);
  while (slug.endsWith('-')) slug = slug.slice(0, -1);
  return slug;
}

/** What a security update of Renovate needs, by the reason of its entry. */
const SECURITY_NOTE: Readonly<Record<string, string>> = {
  'red security update': 'repair the red CI of the security update',
  'security update to rebase': 'rebase the security update onto main',
  'green security update': 'merge the green security update',
};

const packPath = (name: string): string => `${PACK_FOLDER}/${name}.md`;

/** A package with the fields every kind shares; the size of the pack is set later. */
function made(
  fields: Partial<Package> & Pick<Package, 'name' | 'kind'>,
): Package {
  return {
    pull: null,
    branch: null,
    pulls: [],
    issues: [],
    stage: null,
    reason: '',
    note: '',
    pack: packPath(fields.name),
    tokens: 0,
    warning: null,
    ...fields,
  };
}

function pullPackage(
  pull: Pull,
  fields: Pick<Package, 'stage' | 'reason' | 'note'>,
): Package {
  return made({
    name: `pr-${pull.number}`,
    kind: 'pull',
    pull: pull.number,
    branch: pull.branch,
    issues: namedBy(pull).sort(compareNumbers),
    ...fields,
  });
}

const isCounted = (pull: Pull): boolean => isOwn(pull) && !isDesignStudy(pull);

/** The own pull requests that need work, the oldest first. */
function ownPackages(pulls: readonly Pull[]): Package[] {
  return pulls
    .filter(isCounted)
    .sort(
      (left, right) =>
        compareText(left.createdAt, right.createdAt) ||
        left.number - right.number,
    )
    .flatMap((pull) => {
      const status = pullStatus(pull);
      const action = PULL_ACTION[status];
      return action
        ? [
            pullPackage(pull, {
              stage: null,
              reason: `open pull request: ${status}`,
              note: action,
            }),
          ]
        : [];
    });
}

/** The entries that may join the first one: the same stage and a shared domain label, children of the same parent first. */
function partnersOf(first: Entry, rest: readonly Entry[]): Entry[] {
  if (first.kind !== 'issue' || first.closing) return [];
  const family = (entry: Entry): number =>
    first.parent !== null && entry.parent === first.parent ? 0 : 1;
  return rest
    .filter(
      (entry) =>
        entry.kind === 'issue' &&
        !entry.closing &&
        entry.stage === first.stage &&
        entry.domains.some((domain) => first.domains.includes(domain)),
    )
    .sort((left, right) => family(left) - family(right))
    .slice(0, BUNDLE_LIMIT - 1);
}

/** Why the issues of a package are together, in a line. */
function whyOf(first: Entry, partners: readonly Entry[]): string {
  if (first.kind !== 'issue') return `no issue: ${first.reason}`;
  if (first.closing)
    return 'closing package of its parent: acceptance, cleanup, OKF';
  if (!partners.length)
    return first.domains.length
      ? 'one issue: no other buildable issue of its domain on this stage'
      : 'one issue: it has no domain label';
  const shared = DOMAINS.filter(
    (domain) =>
      first.domains.includes(domain) &&
      partners.some((entry) => entry.domains.includes(domain)),
  );
  const family = partners.some(
    (entry) => first.parent !== null && entry.parent === first.parent,
  );
  return `bundled by ${shared.map((domain) => `domain:${domain}`).join(', ')}${family ? `; children of #${first.parent} first` : ''}`;
}

function newPackage(first: Entry, partners: readonly Entry[]): Package {
  const issues = [first, ...partners]
    .filter((entry) => entry.kind === 'issue')
    .map((entry) => entry.number!);
  const name =
    first.kind === 'issue'
      ? `issue-${issues.join('-')}`
      : `${first.kind}-${slugOf(first.key)}`;
  return made({
    name,
    kind: 'new',
    branch:
      first.kind === 'issue'
        ? `claude/${slugOf(first.title)}-${first.number}`
        : `claude/${name}`,
    issues,
    stage: first.stage,
    reason: first.reason,
    note: whyOf(first, partners),
  });
}

/** The ordinary Renovate updates in one package on the last stage. */
function renovatePackage(group: readonly Entry[]): Package {
  return made({
    name: 'renovate-updates',
    kind: 'renovate',
    pulls: group.map((entry) => entry.number!).sort(compareNumbers),
    stage: group[0]!.stage,
    reason: 'renovate updates the loop may bring on',
    note: 'the ordinary updates of Renovate are one package on the last stage',
  });
}

/** The stage of blocks-ci, security bugs and red runs: it comes first and may exceed the limit of own pull requests by one package (#710). */
const FIRST_STAGE = 1;

interface Cutting {
  /** How many more own pull requests may be opened; a package of stage 1 may take it to -1, one over the limit. */
  room: number;
  used: Set<Entry>;
}

function packageOf(
  entry: Entry,
  entries: readonly Entry[],
  pulls: readonly Pull[],
  cutting: Cutting,
): Package | null {
  if (entry.kind === 'security-pull') {
    const pull = pulls.find((item) => item.number === entry.number);
    cutting.used.add(entry);
    return pull
      ? pullPackage(pull, {
          stage: entry.stage,
          reason: entry.reason,
          note: SECURITY_NOTE[entry.reason] ?? entry.reason,
        })
      : null;
  }
  if (entry.kind === 'renovate') {
    const group = entries.filter((item) => item.kind === 'renovate');
    for (const item of group) cutting.used.add(item);
    return renovatePackage(group);
  }
  // Stage 1 may take one place beyond the limit, not two (#710).
  if (cutting.room < (entry.stage === FIRST_STAGE ? 0 : 1)) return null;
  const rest = entries.filter(
    (item) => item !== entry && !cutting.used.has(item),
  );
  const partners = partnersOf(entry, rest);
  for (const item of [entry, ...partners]) cutting.used.add(item);
  cutting.room -= 1;
  return newPackage(entry, partners);
}

/**
 * At most PACKAGE_LIMIT packages: the entries of stages 0 and 1 first, then
 * the own pull requests that need work, then the other entries in their
 * order. A new package needs room under the limit of own pull requests, but
 * for stage 1 (#710): with the room used up it is still proposed, once: one
 * package may exceed the limit, not two. After that no package of a later
 * stage is proposed.
 */
export function packagesOf(
  entries: readonly Entry[],
  pulls: readonly Pull[],
): Package[] {
  const packages: Package[] = [];
  const cutting: Cutting = {
    room: OWN_PULL_LIMIT - pulls.filter(isCounted).length,
    used: new Set(),
  };
  const take = (entry: Entry): void => {
    if (packages.length >= PACKAGE_LIMIT || cutting.used.has(entry)) return;
    const found = packageOf(entry, entries, pulls, cutting);
    if (found) packages.push(found);
  };
  // Stage 0 (release housekeeping) stays before stage 1, as in the order of the entries.
  for (const entry of entries) if (entry.stage <= FIRST_STAGE) take(entry);
  packages.push(
    ...ownPackages(pulls).slice(0, PACKAGE_LIMIT - packages.length),
  );
  for (const entry of entries) if (entry.stage > FIRST_STAGE) take(entry);
  return packages;
}
