// Changelog fragments and the release pull request (owner, 2026-11-12):
// every player-visible pull request adds changes/<name>.md in German; the
// release pull request bundles them into CHANGELOG.md and VERSION; its merge
// tags the release. See okf/ops/branching-release.md.
//
//   node scripts/changelog.ts check <base-sha>      fragments valid, and one
//        present when the pull request changes the game (CI)
//   node scripts/changelog.ts next-version [branch]  CalVer of the next
//        release; branch is the release branch being rebuilt
//   node scripts/changelog.ts release <version>      write CHANGELOG.md and
//        VERSION, remove the fragments, print the section
//   node scripts/changelog.ts notes <version>        the section of a release
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const KINDS = ['neu', 'geändert', 'behoben'] as const;
export type Kind = (typeof KINDS)[number];
const HEADINGS: Record<Kind, string> = {
  neu: 'Neu',
  geändert: 'Geändert',
  behoben: 'Behoben',
};
export const MAX_TEXT = 300;
const DIR = 'changes';
const CHANGELOG = 'CHANGELOG.md';
const VERSION = 'VERSION';
export const SKIP_LABEL = 'kein-changelog';
/** Paths whose changes players can notice; they need a fragment. */
const PLAYER_PATHS = [
  'src/client/',
  'src/core/',
  'src/features/',
  'src/server/game/',
  // Admin routes: what the admin can do anew is in the changelog (owner, 2026-11-17).
  'src/server/http/',
];
const TITLE = '# Neuigkeiten';

export interface Fragment {
  name: string;
  kind: Kind;
  text: string;
}

/** Reads one fragment; throws with the reason when it is malformed. */
export function parseFragment(name: string, content: string): Fragment {
  const m = /^---\n(?<head>[\s\S]*?)\n---\n(?<body>[\s\S]*)$/.exec(
    content.replace(/\r\n/g, '\n'),
  );
  if (!m?.groups) throw new Error(`${name}: front matter "---" is missing`);
  const kind = /^art:\s*(\S+)\s*$/m.exec(m.groups.head!)?.[1];
  if (!KINDS.includes(kind as Kind))
    throw new Error(`${name}: "art" must be one of ${KINDS.join(', ')}`);
  // Each run of white space with a line break becomes one space. The match
  // starts only where a run starts, so it stays linear (#367).
  const text = m.groups.body!.trim().replace(/(?<!\s)\s*\n\s*/g, ' ');
  if (!text) throw new Error(`${name}: the text is empty`);
  if (text.length > MAX_TEXT)
    throw new Error(`${name}: the text has more than ${MAX_TEXT} characters`);
  if (/^#/.test(text)) throw new Error(`${name}: no headings, one entry only`);
  return { name, kind: kind as Kind, text };
}

/** New first, then changed, then fixed; within a kind by file name. */
export function ordered(fragments: readonly Fragment[]): Fragment[] {
  return [...fragments].sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      a.name.localeCompare(b.name),
  );
}

export function section(
  version: string,
  date: string,
  fragments: readonly Fragment[],
): string {
  const lines = [`## Version ${version} – ${date}`];
  for (const kind of KINDS) {
    const items = ordered(fragments).filter((f) => f.kind === kind);
    if (!items.length) continue;
    lines.push('', `### ${HEADINGS[kind]}`, '');
    for (const f of items) lines.push(`- ${f.text}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Puts the newest section right below the title. */
export function prepend(changelog: string, newSection: string): string {
  const body = changelog.startsWith(TITLE)
    ? changelog.slice(TITLE.length).replace(/^\n+/, '')
    : changelog;
  return `${TITLE}\n\n${newSection}${body ? `\n${body}` : ''}`;
}

/** The section of one version, or null. */
export function sectionOf(changelog: string, version: string): string | null {
  const start = changelog.indexOf(`## Version ${version} – `);
  if (start < 0) return null;
  const next = changelog.indexOf('\n## ', start + 1);
  return (
    changelog.slice(start, next < 0 ? undefined : next + 1).trimEnd() + '\n'
  );
}

/**
 * CalVer YY.M.MICRO in Europe/Berlin: the first release of a month is .1
 * (owner, 2026-12-05; releases up to 26.12.0 started at .0), every further one
 * counts up.
 */
export function nextVersion(tags: readonly string[], now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: '2-digit',
    month: 'numeric',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  const yy = part('year');
  const mm = part('month');
  const prefix = `${yy}.${Number(mm)}.`;
  const micros = tags
    .filter((t) => t.startsWith(prefix))
    .map((t) => t.slice(prefix.length))
    .filter((m) => /^(0|[1-9]\d*)$/.test(m))
    .map(Number);
  return `${prefix}${micros.length ? Math.max(...micros) + 1 : 1}`;
}

/**
 * The time of the release: now, or RELEASE_NOW (an ISO time) for the tests
 * of release-pr.sh, which would otherwise depend on the month of the clock
 * (the CalVer of nextVersion is the month in Europe/Berlin).
 */
const releaseNow = (): Date =>
  process.env.RELEASE_NOW ? new Date(process.env.RELEASE_NOW) : new Date();

export const germanDate = (now: Date): string =>
  new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);

/**
 * Why a pull request needs a fragment it does not have, or null. `changed`
 * holds every changed path, deletions included; a deleted fragment does not
 * count, a deleted game file does.
 */
export function missingFragment(
  changed: readonly string[],
  labels: readonly string[],
  deleted: readonly string[] = [],
): string | null {
  if (labels.includes(SKIP_LABEL)) return null;
  const game = changed.filter((f) => PLAYER_PATHS.some((p) => f.startsWith(p)));
  if (!game.length) return null;
  // Only a top-level file that still exists is read by the release.
  const fragment = changed.some(
    (f) =>
      !deleted.includes(f) &&
      f.startsWith(`${DIR}/`) &&
      !f.slice(DIR.length + 1).includes('/') &&
      f.endsWith('.md') &&
      !isReadme(f),
  );
  return fragment
    ? null
    : `The game changes (${game.slice(0, 3).join(', ')}${game.length > 3 ? ', …' : ''}) need a fragment in ${DIR}/ (German, see ${DIR}/README.md), or the label "${SKIP_LABEL}".`;
}

const isReadme = (f: string): boolean =>
  path.basename(f).toLowerCase() === 'readme.md';

/** The file's text, or null when it does not exist (no check-then-read race). */
function readIfPresent(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

function fragmentFiles(): string[] {
  try {
    return readdirSync(DIR);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

function readFragments(): Fragment[] {
  return fragmentFiles()
    .filter((f) => f.endsWith('.md') && !isReadme(f))
    .map((f) => parseFragment(f, readFileSync(path.join(DIR, f), 'utf8')));
}

const git = (...args: string[]): string =>
  execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function check(base: string | undefined): number {
  if (!base) throw new Error('Usage: changelog.ts check <base-sha>');
  readFragments();
  const list = (...filter: string[]): string[] =>
    git('diff', '--name-only', '--no-renames', ...filter, `${base}...HEAD`)
      .split('\n')
      .filter(Boolean);
  const labels = (process.env.PR_LABELS ?? '').split(',').filter(Boolean);
  const reason = missingFragment(list(), labels, list('--diff-filter=D'));
  if (reason) {
    console.log(`::error::${reason}`);
    return 1;
  }
  console.log('Changelog fragments are fine.');
  return 0;
}

function release(version: string | undefined): number {
  if (!version || !/^\d{2}\.([1-9]|1[0-2])\.(0|[1-9]\d*)$/.test(version))
    throw new Error('Usage: changelog.ts release <YY.M.MICRO>');
  const fragments = readFragments();
  const old = readIfPresent(CHANGELOG) ?? TITLE;
  const part = fragments.length
    ? section(version, germanDate(releaseNow()), fragments)
    : '';
  if (part) writeFileSync(CHANGELOG, prepend(old, part));
  writeFileSync(VERSION, `${version}\n`);
  for (const f of fragments) rmSync(path.join(DIR, f.name));
  process.stdout.write(part);
  return 0;
}

function notes(version: string | undefined): number {
  const text = readIfPresent(CHANGELOG) ?? '';
  process.stdout.write(
    sectionOf(text, version ?? '') ??
      'Keine für Spieler sichtbaren Änderungen.\n',
  );
  return 0;
}

/**
 * The release branches whose VERSION the release branch `own` must not
 * pick, from the release branches `refs` (full ref names under `prefix`):
 * every other one, but a hotfix ignores the release pull request of main,
 * which moves up on its rebuild after the hotfix release (owner,
 * 2026-11-25, 108a).
 */
export function heldBy(
  own: string | undefined,
  refs: readonly string[],
  prefix: string,
): string[] {
  const hotfix = own?.startsWith('release/hotfix/') ?? false;
  return refs.filter(
    (ref) =>
      ref !== '' &&
      ref !== `${prefix}${own ?? ''}` &&
      !(hotfix && ref === `${prefix}release/main`),
  );
}

/**
 * Every tag, the version in VERSION (a merged release pull request is not
 * tagged yet while its CI push run is still running) and the versions held
 * by the other open release branches (`heldBy`). `own` is the release
 * branch being rebuilt.
 */
function usedVersions(own: string | undefined): string[] {
  const used = git('tag', '--list').split('\n').filter(Boolean);
  const current = readIfPresent(VERSION)?.trim();
  if (current) used.push(current);
  const prefix = 'refs/remotes/origin/';
  const branches = heldBy(
    own,
    git('for-each-ref', '--format=%(refname)', `${prefix}release/`).split('\n'),
    prefix,
  );
  for (const ref of branches) {
    try {
      used.push(git('show', `${ref}:${VERSION}`).trim());
    } catch {
      // A release branch without VERSION reserves nothing.
    }
  }
  return used;
}

function main(): number {
  const [command, arg] = process.argv.slice(2);
  switch (command) {
    case 'check':
      return check(arg);
    case 'next-version':
      console.log(nextVersion(usedVersions(arg), releaseNow()));
      return 0;
    case 'release':
      return release(arg);
    case 'notes':
      return notes(arg);
    case undefined:
    default:
      console.error(
        'Usage: changelog.ts check <base> | next-version [branch] | release <version> | notes <version>',
      );
      return 1;
  }
}

if (import.meta.main) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.log(`::error::${(e as Error).message}`);
    process.exitCode = 1;
  }
}
