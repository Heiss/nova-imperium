// Ratchet files of the code checks (#546, owner, 2026-11-30): a checked-in
// list of today's findings per key (a file, a folder) that may only shrink.
// Each line is `<key> <count>`, or `<key>` alone for one finding; blank
// lines and lines starting with `#` are comments. The checks hold three
// rules:
//   - tight: a key has exactly as many findings as its line says (no line
//     means none), so a new finding fails and a removed one must be taken
//     off the list in the same change (`--write` does that);
//   - only down: no line holds more than on the base of the change, the
//     branch it goes into; a file that was moved keeps the line of its old
//     path (git's rename detection). Only the owner raises a ratchet;
//   - at zero the list is empty and the rule becomes a hard error.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from './cli.ts';
import { baseOf } from './size-ratchet.ts';

/** The findings per key. */
export type Counts = ReadonlyMap<string, number>;

/** Parses a ratchet file; a malformed or repeated line throws. */
export function parseCounts(text: string, file: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [index, source] of text.split('\n').entries()) {
    const line = source.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(\S+)(?: +([1-9]\d*))?$/.exec(line);
    if (!match) throw new Error(`${file}:${index + 1}: not "<key> <count>"`);
    const name = match[1]!;
    if (counts.has(name))
      throw new Error(`${file}:${index + 1}: ${name} again`);
    counts.set(name, Number(match[2] ?? 1));
  }
  return counts;
}

/**
 * The ratchet file for <counts>: the header as comments, then one line per
 * key with findings, sorted; `<key>` alone where every count is one and
 * <bare> is set.
 */
export function formatCounts(
  counts: Counts,
  header: readonly string[],
  bare = false,
): string {
  const lines = [...counts]
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([name, count]) => (bare && count === 1 ? name : `${name} ${count}`));
  return [...header.map((line) => `# ${line}`), ...lines, ''].join('\n');
}

/**
 * The keys of <counts> as they are named now: a key whose file was moved
 * (<moved>: new path to old path) carries the count of its old path.
 */
export function carried(
  counts: Counts,
  moved: ReadonlyMap<string, string>,
): Map<string, number> {
  const result = new Map(counts);
  for (const [current, before] of moved) {
    const count = counts.get(before);
    if (count === undefined || counts.has(current)) continue;
    result.delete(before);
    result.set(current, count);
  }
  return result;
}

/** Why <found> does not match the ratchet file <stored> exactly. */
export function mismatches(
  found: Counts,
  stored: Counts,
  file: string,
  what: string,
): string[] {
  const errors: string[] = [];
  for (const name of new Set([...found.keys(), ...stored.keys()])) {
    const current = found.get(name) ?? 0;
    const allowed = stored.get(name) ?? 0;
    if (current > allowed)
      errors.push(
        `${name}: ${current} ${what}, ${file} allows ${allowed}. Remove the new ones; only the owner raises a ratchet (#546).`,
      );
    else if (current < allowed)
      errors.push(
        `${name}: ${current} ${what}, ${file} still says ${allowed}. Lower the line in the same change (--write).`,
      );
  }
  return errors.sort();
}

/**
 * The lines of <stored> above the base <base> (its keys carried over the
 * moves since): only the owner raises a ratchet.
 */
export function raised(
  stored: Counts,
  base: Counts,
  moved: ReadonlyMap<string, string>,
  file: string,
): string[] {
  const earlier = carried(base, moved);
  const errors: string[] = [];
  for (const [name, count] of stored) {
    const baseCount = earlier.get(name) ?? 0;
    if (count > baseCount)
      errors.push(
        `${name}: ${file} allows ${count}, ${baseCount} on the base. A ratchet only goes down; only the owner raises it (#546).`,
      );
  }
  return errors.sort();
}

/**
 * The ratchet file lowered to <found>: each line carried over the moves and
 * never above what it allowed; a key without a line gets none.
 */
export function lowered(
  found: Counts,
  stored: Counts,
  moved: ReadonlyMap<string, string>,
): Map<string, number> {
  const result = new Map<string, number>();
  for (const [name, allowed] of carried(stored, moved)) {
    const current = Math.min(found.get(name) ?? 0, allowed);
    if (current > 0) result.set(name, current);
  }
  return result;
}

/** Runs git in <root>: its exit code and its output. */
export function runGit(
  root: string,
  args: readonly string[],
): { status: number; out: string } {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { status: result.status ?? 1, out: result.stdout ?? '' };
}

/** The files moved since <base> (git's rename detection): new path to old. */
export function movedSince(root: string, base: string): Map<string, string> {
  const diff = runGit(root, ['diff', '-M', '--name-status', base]);
  if (diff.status) throw new Error(`git diff against ${base} failed`);
  const moved = new Map<string, string>();
  for (const line of diff.out.split('\n')) {
    const [status, before, current] = line.split('\t');
    if (status?.startsWith('R') && before && current)
      moved.set(current, before);
  }
  return moved;
}

/** The text of <file> on <base>, or undefined while it was not there. */
export function textAt(
  root: string,
  base: string,
  file: string,
): string | undefined {
  const shown = runGit(root, ['cat-file', 'blob', `${base}:${file}`]);
  return shown.status === 0 ? shown.out : undefined;
}

/** One ratchet check: its file, what it counts and how it finds them. */
export interface Ratchet {
  /** The ratchet file, relative to the root. */
  file: string;
  /** What a finding is, in the plural („names shorter than 4“). */
  what: string;
  /** The comment at the head of the file. */
  header: readonly string[];
  /** Lines without a count for a single finding. */
  bare?: boolean;
  /** The findings of the checkout at <root>. */
  find: (root: string) => Counts | Promise<Counts>;
}

/** How a ratchet check is run. */
export interface Options {
  /** The base the change is measured against, undefined without one. */
  base: string | undefined;
  /** Lower the ratchet file to the findings instead of checking it. */
  write: boolean;
  /**
   * The owner allowed a raise: the pull request carries the label
   * OWNER_REVIEW (owner, 2026-12-01, #546 3, like #555).
   */
  ownerRaise?: boolean;
}

/** The label of a pull request with which the owner allows a raise. */
export const OWNER_REVIEW = 'owner-review';

/**
 * The labels that count in a run: those of the pull request (`PR_LABELS`,
 * the plain list, empty without a label), and for a push or a merge group,
 * which carry none, the label itself: the raise passed the pull request
 * already [V]. The workflow passes no fallback of its own: an empty list of a
 * pull request must stay empty (review of #652).
 */
/** The files git tracks at <root>; none when it is no checkout. A generated file is ignored only while it is not among them (review of #652, 6). */
export function trackedFiles(root: string): Set<string> {
  const listed = spawnSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return new Set(
    listed.status === 0 ? listed.stdout.split('\0').filter(Boolean) : [],
  );
}

export const labelsOf = (env: {
  GITHUB_EVENT_NAME?: string;
  PR_LABELS?: string;
}): string | undefined =>
  env.GITHUB_EVENT_NAME === 'push' || env.GITHUB_EVENT_NAME === 'merge_group'
    ? OWNER_REVIEW
    : env.PR_LABELS;

/** Whether the labels (comma-separated, as the CI passes them) allow a raise. */
export const ownerAllows = (labels: string | undefined): boolean =>
  (labels ?? '').split(',').includes(OWNER_REVIEW);

/** The result of a check: its exit code and what it says. */
export interface Outcome {
  code: number;
  lines: string[];
}

const total = (counts: Counts): number =>
  [...counts.values()].reduce((running, count) => running + count, 0);

/** Checks (or with `write` lowers) the ratchet file of <ratchet> at <root>. */
export async function runRatchet(
  root: string,
  ratchet: Ratchet,
  { base, write, ownerRaise = false }: Options,
  files: {
    read: (file: string) => string;
    save: (file: string, text: string) => void;
  },
): Promise<Outcome> {
  const found = await ratchet.find(root);
  const stored = parseCounts(files.read(ratchet.file), ratchet.file);
  const moved = base === undefined ? new Map() : movedSince(root, base);
  if (write) {
    const lower = lowered(found, stored, moved);
    files.save(ratchet.file, formatCounts(lower, ratchet.header, ratchet.bare));
    return {
      code: 0,
      lines: [`${ratchet.file}: ${total(lower)} ${ratchet.what} allowed now.`],
    };
  }
  const baseText =
    base === undefined ? undefined : textAt(root, base, ratchet.file);
  const raises =
    baseText === undefined
      ? []
      : raised(
          stored,
          parseCounts(baseText, `${base}:${ratchet.file}`),
          moved,
          ratchet.file,
        );
  const errors = [
    ...mismatches(found, stored, ratchet.file, ratchet.what),
    ...(ownerRaise ? [] : raises),
  ];
  if (errors.length) return { code: 1, lines: errors };
  const allowed = raises.map(
    (line) => `${line} Allowed: the label ${OWNER_REVIEW}.`,
  );
  const count = total(found);
  return {
    code: 0,
    lines: [
      ...allowed,
      count
        ? `${ratchet.file}: ${count} ${ratchet.what}, as the ratchet allows${base === undefined ? ' (no base to compare with)' : ''}.`
        : `${ratchet.file}: no ${ratchet.what} left: every new one fails (#546).`,
    ],
  };
}

/**
 * The command of a ratchet: checks the file against the base (<args>: the
 * base, or nothing for the merge base with origin/main) or, with `--write`,
 * lowers it; prints what it found.
 */
export async function ratchetCommand(
  ratchet: Ratchet,
  root: string,
  args: readonly string[],
  onCi: boolean,
  labels?: string,
): Promise<number> {
  const write = args.includes('--write');
  const given = args.find((value) => value !== '--write');
  const { code, lines } = await runRatchet(
    root,
    ratchet,
    {
      base: baseOf(root, given, onCi),
      write,
      ownerRaise: ownerAllows(labels),
    },
    {
      read: (file) => readFileSync(path.join(root, file), 'utf8'),
      save: (file, text) => writeFileSync(path.join(root, file), text),
    },
  );
  for (const line of lines) (code ? console.error : console.log)(line);
  return code;
}

/**
 * Runs a ratchet command from the command line: the checkout, its arguments,
 * whether it runs on CI and the labels of the pull request (#546); an error
 * is printed and exits 1.
 */
export async function runRatchetCli(
  command: (
    root: string,
    args: readonly string[],
    onCi: boolean,
    labels: string | undefined,
  ) => Promise<number>,
): Promise<void> {
  const done = await command(
    process.cwd(),
    process.argv.slice(2),
    process.env.CI === 'true',
    labelsOf(process.env),
  ).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  });
  runCli(() => done);
}

/** Runs the command of <ratchet> from the command line. */
export const ratchetCli = (ratchet: Ratchet): Promise<void> =>
  runRatchetCli((root, args, onCi, labels) =>
    ratchetCommand(ratchet, root, args, onCi, labels),
  );
