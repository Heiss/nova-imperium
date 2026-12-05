// Sharded mutation runs (owner, 2026-11-12 and 2026-11-13, #131). Stryker
// runs in SHARDS parallel jobs (12 since 2026-11-20); this script splits the
// files it mutates between them and merges their reports again for the gate
// (scripts/mutation-gate.ts). SHARDS is the only place that holds the number:
// the matrix and the names of the jobs in the workflows follow the plan.
//
//   node scripts/mutation-shards.ts plan
//        prints the plan, a JSON list of SHARDS lists of "mutate" entries: the
//        files of the "mutate" globs in stryker.config.json, weighed by the
//        test time of their mutants in the weights of the state
//        (reports/mutation-state.json), else in the last report
//        (reports/mutation/mutation.json), else by their lines; a file the
//        weights do not know costs as much as the mean file they know
//        (owner, 2026-11-20); a file
//        heavier than half a shard is cut into line ranges between its
//        top-level statements ("file:from-to") (owner, 2026-11-13, #131).
//        Every file and range stays on its shard of the plan in the state;
//        new ones go onto the lightest shard, and a shard above 1.5 times
//        the mean gives entries to the lightest (owner, 2026-11-13, #141).
//        It writes the state again with the new plan for the gate job.
//   node scripts/mutation-shards.ts numbers
//        prints the shard numbers of the plan in MUTATION_PLAN as a JSON
//        list, 1 to the number of shards: the matrix of the shard jobs
//   node scripts/mutation-shards.ts weights <state> <report>
//        takes the test time of every mutant the merged report ran into the
//        weights of the state; a mutant without a time (a result Stryker
//        took over) keeps its old one (owner, 2026-11-13, #141); a file of
//        the plan that the report leaves out has no mutants and weighs 0
//        from then on
//   node scripts/mutation-shards.ts config <n>
//        writes the Stryker configuration of shard n (1 to SHARDS) of the plan in
//        MUTATION_PLAN to reports/stryker-shard.config.json: the same
//        configuration with only its files and without the break threshold,
//        which the gate checks on the merged report; the incremental file
//        (reports/stryker-incremental.json) keeps only the shard's files
//        and lines; a cut file whose source changed starts without it
//   node scripts/mutation-shards.ts drop-static
//        removes the results of the static mutants that are not killed and
//        of the mutants without coverage from the incremental file before
//        an incremental run, so they run again; without the file it does
//        nothing (owner, 2026-11-14, #201; 2026-11-30, #371; #777)
//   node scripts/mutation-shards.ts merge <out> <report>...
//        merges the shard reports into one (union of the files, the mutants
//        of a cut file joined) and fails unless each shard of the plan in
//        MUTATION_PLAN ran exactly once with exactly its entries, reported
//        only its files and lines, no mutant twice, and the ranges of every
//        cut file cover it completely
import {
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, matchesGlob } from 'node:path';
import type * as TS from 'typescript';
import { runCli } from './cli.ts';

/** The number of shards of a complete run (owner, 2026-11-20: 12, was 6). */
export const SHARDS = 12;
/**
 * A shard may weigh up to this times the mean of all shards before the
 * plan moves entries away from it (#141).
 */
export const TOLERANCE = 1.5;
const CONFIG = 'stryker.config.json';
const REPORT = 'reports/mutation/mutation.json';
const STATE = 'reports/mutation-state.json';
const SHARD_CONFIG = 'reports/stryker-shard.config.json';
const INCREMENTAL = 'reports/stryker-incremental.json';

/** The fields of a mutant the plan and the merge read. */
export interface Mutant {
  /** Milliseconds Stryker spent testing it. */
  duration?: number;
  /** Code run when the module loads: every test runs again for it. */
  static?: boolean;
  mutatorName?: string;
  replacement?: string;
  location?: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
  [key: string]: unknown;
}

export interface Report {
  files: Record<
    string,
    { mutants: Mutant[]; source?: string; [key: string]: unknown }
  >;
  testFiles?: unknown;
  thresholds?: unknown;
  [key: string]: unknown;
}

export interface StrykerConfig {
  mutate: string[];
  thresholds: { high: number; low: number; break: number | null };
  [key: string]: unknown;
}

/**
 * The files Stryker mutates: the patterns in their order, a pattern with "!"
 * removes what it matches. Sorted, so the plan does not depend on the order
 * of the file system.
 */
export function mutatedFiles(
  patterns: readonly string[],
  glob: (pattern: string) => string[] = (p) => globSync(p),
): string[] {
  let files: string[] = [];
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) {
      const exclude = pattern.slice(1);
      files = files.filter((f) => !matchesGlob(f, exclude));
    } else {
      files.push(...glob(pattern).map((f) => f.split('\\').join('/')));
    }
  }
  return [...new Set(files)].sort();
}

/**
 * The cost of a mutant in the last report: the milliseconds Stryker spent
 * on it. A mutant without a time costs the mean of its kind (static or
 * not); a report without any time counts each mutant as 1, as before. A
 * line costs as much as a mutant that is not static (about one mutant a
 * line): the weight of a file without any other weight to go by (weigh).
 */
export function costs(report: Report | undefined): {
  mutant: (m: Mutant) => number;
  line: number;
} {
  const all = Object.values(report?.files ?? {}).flatMap((f) => f.mutants);
  const mean = (ms: Mutant[]): number | undefined => {
    const timed = ms.filter((m) => typeof m.duration === 'number');
    return timed.length
      ? timed.reduce((t, m) => t + m.duration!, 0) / timed.length
      : undefined;
  };
  const other = mean(all.filter((m) => !m.static));
  const fixed = mean(all.filter((m) => m.static)) ?? other;
  const any = mean(all);
  if (any === undefined) return { mutant: () => 1, line: 1 };
  return {
    mutant: (m) =>
      typeof m.duration === 'number'
        ? m.duration
        : ((m.static ? fixed : other) ?? any),
    line: other ?? any,
  };
}

/**
 * Weight of each file: the cost of its mutants in the last report. A file
 * the report does not know (new since that run) costs as much as the mean
 * of the files that have a weight; only without any such file it costs its
 * lines (owner, 2026-11-20).
 *
 * Measured on the complete report of 2026-11-14 (132 files, 6069 mutants,
 * 0.3 to 0.5 of the files made unknown at random, 600 draws, 6 and 12
 * shards): of eleven estimates (lines, bytes, imports, syntactic mutant
 * counts, a fit on them, the mean of files with the same name, the median)
 * none beat the mean file: the highest planned shard was 1.14 (6 shards) and
 * 1.28 (12) times the ideal one, against 1.20 and 1.39 for the lines times
 * the mean mutant. The time of a file hardly follows its size: Pearson 0.34 for
 * the lines, 0.35 for the real number of mutants, 0.42 for the imports,
 * because static mutants cost up to the whole test suite each.
 */
export function weigh(
  files: readonly string[],
  report: Report | undefined,
  lines: (file: string) => number,
): Record<string, number> {
  const cost = costs(report);
  const weights: Record<string, number> = {};
  const unknown: string[] = [];
  for (const file of files) {
    const known = report?.files[file];
    if (known)
      weights[file] = known.mutants.reduce((t, m) => t + cost.mutant(m), 0);
    else unknown.push(file);
  }
  const weighed = Object.values(weights).filter((w) => w > 0);
  const mean = weighed.length
    ? weighed.reduce((t, w) => t + w, 0) / weighed.length
    : undefined;
  for (const file of unknown) weights[file] = mean ?? lines(file) * cost.line;
  return weights;
}

const RANGE = /^(.*):(\d+)-(\d+)$/;

/** A "mutate" entry: a whole file, or its lines from-to (1-based, inclusive). */
export function entryOf(entry: string): {
  file: string;
  from?: number;
  to?: number;
} {
  const m = RANGE.exec(entry);
  return m
    ? { file: m[1]!, from: Number(m[2]), to: Number(m[3]) }
    : { file: entry };
}

/**
 * The lines after which a file can be cut: the end of each top-level
 * statement that the next one does not share. Stryker mutates a node only
 * when it lies wholly in one range of its "mutate" entry; a node never
 * spans two top-level statements, so a cut between them loses no mutant.
 */
export function cuts(file: string, source: string): number[] {
  // Loaded only to cut a file: the merge in the gate job runs without
  // the dependencies.
  const ts = createRequire(import.meta.url)('typescript') as typeof TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const line = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const at: number[] = [];
  sf.statements.forEach((statement, i) => {
    const next = sf.statements[i + 1];
    if (!next) return;
    const end = line(statement.end);
    if (line(next.getStart(sf)) > end) at.push(end);
  });
  return at;
}

/**
 * A file cut into line ranges that cover it completely, each weighed by
 * the cost of the mutants of the last report that start in it. A piece
 * without cost joins its neighbour (the one before it, the first ones the
 * one after them), so a shard does not collect scattered empty ranges.
 */
export function pieces(
  file: string,
  source: string,
  mutants: readonly Mutant[],
  cost: (m: Mutant) => number,
): Record<string, number> {
  const bounds = [0, ...cuts(file, source), source.split('\n').length];
  const list: [number, number, number][] = [];
  for (let i = 1; i < bounds.length; i++) {
    const from = bounds[i - 1]! + 1;
    const to = bounds[i]!;
    const weight = mutants
      .filter((m) => {
        const start = m.location?.start.line ?? 0;
        return start >= from && start <= to;
      })
      .reduce((t, m) => t + cost(m), 0);
    const last = list.at(-1);
    if (last && (weight === 0 || last[2] === 0)) {
      last[1] = to;
      last[2] += weight;
    } else list.push([from, to, weight]);
  }
  return Object.fromEntries(
    list.map(([from, to, weight]) => [`${file}:${from}-${to}`, weight]),
  );
}

/**
 * The units of the split: every file, but a TypeScript file heavier than
 * half a shard is replaced by its pieces, so no shard waits on one file.
 */
export function units(
  weights: Record<string, number>,
  report: Report | undefined,
  read: (file: string) => string,
  shards = SHARDS,
): Record<string, number> {
  const total = Object.values(weights).reduce((t, w) => t + w, 0);
  const limit = total / shards / 2;
  const cost = costs(report).mutant;
  const result: Record<string, number> = {};
  for (const [file, weight] of Object.entries(weights)) {
    const source = file.endsWith('.ts') && weight > limit ? read(file) : '';
    const parts = source
      ? pieces(file, source, report?.files[file]?.mutants ?? [], cost)
      : {};
    if (Object.keys(parts).length > 1) Object.assign(result, parts);
    else result[file] = weight;
  }
  return result;
}

type Lines = [number, number];

/** The line ranges of the cut files in a list of "mutate" entries. */
function cutRanges(entries: readonly string[]): Map<string, Lines[]> {
  const ranges = new Map<string, Lines[]>();
  for (const e of entries) {
    const { file, from, to } = entryOf(e);
    if (from !== undefined && to !== undefined)
      ranges.set(file, [...(ranges.get(file) ?? []), [from, to]]);
  }
  return ranges;
}

/** Sorted ranges, neighbours joined into one. */
function joinRanges(list: readonly Lines[]): Lines[] {
  const joined: Lines[] = [];
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
    const prev = joined.at(-1);
    if (prev && prev[1] + 1 === from) prev[1] = to;
    else joined.push([from, to]);
  }
  return joined;
}

/**
 * Pieces of one file on the same shard become one range, and a file whose
 * pieces all landed on one shard becomes the whole file again.
 */
export function join(plan: readonly string[][]): string[][] {
  const shardsOf = new Map<string, number>();
  for (const entries of plan)
    for (const file of cutRanges(entries).keys())
      shardsOf.set(file, (shardsOf.get(file) ?? 0) + 1);
  return plan.map((entries) => {
    const ranges = cutRanges(entries);
    const result = entries.filter((e) => entryOf(e).from === undefined);
    for (const [file, list] of ranges) {
      if (shardsOf.get(file) === 1) result.push(file);
      else
        for (const [from, to] of joinRanges(list))
          result.push(`${file}:${from}-${to}`);
    }
    return result.sort();
  });
}

/**
 * Greedy split, the plan without a previous one: the heaviest file first
 * onto the shard with the least weight (the first of equal shards); equal
 * weights in name order. Each shard lists its files sorted. The same
 * weights give the same plan.
 */
export function split(
  weights: Record<string, number>,
  shards = SHARDS,
): string[][] {
  return settle(weights, undefined, shards).plan;
}

/**
 * The shard (0-based) of the previous plan that held a unit of the split:
 * the one with its whole file, or with the range of the file that holds
 * the unit's first line (line 1 for a whole file). Undefined for a unit the
 * previous plan does not know.
 */
export function shardOf(
  previous: readonly (readonly string[])[],
  unit: string,
): number | undefined {
  const u = entryOf(unit);
  const line = u.from ?? 1;
  const holds = (entry: string): boolean => {
    const e = entryOf(entry);
    if (e.file !== u.file) return false;
    return e.from === undefined || (line >= e.from && line <= e.to!);
  };
  const shard = previous.findIndex((entries) => entries.some(holds));
  return shard === -1 ? undefined : shard;
}

/** The lightest shard, the first of equal ones. */
const lightest = (load: readonly number[]): number =>
  load.indexOf(Math.min(...load));

/**
 * The unit an overfull shard gives away: of those that fit onto the
 * lightest shard without lifting it above the limit, the lightest one that
 * brings the shard within the limit alone, else the heaviest one; equal
 * weights by name. Undefined when none fits.
 */
function giveAway(
  units: readonly string[],
  weights: Record<string, number>,
  excess: number,
  room: number,
): string | undefined {
  const fit = units
    .filter((u) => weights[u]! > 0 && weights[u]! <= room)
    .sort((a, b) => weights[a]! - weights[b]! || (a < b ? -1 : 1));
  return fit.find((u) => weights[u]! >= excess) ?? fit.at(-1);
}

/** A plan of units, how much each shard weighs and which units moved or are new. */
export interface Settled {
  plan: string[][];
  load: number[];
  moved: string[];
  added: string[];
}

/**
 * Moves units away from every shard above the limit onto the lightest,
 * until it is within the limit or no unit fits.
 */
function relieve(
  settled: Settled,
  weights: Record<string, number>,
  limit: number,
): void {
  const { plan, load, moved } = settled;
  plan.forEach((units, s) => {
    for (;;) {
      const t = lightest(load);
      const unit =
        load[s]! > limit
          ? giveAway(units, weights, load[s]! - limit, limit - load[t]!)
          : undefined;
      if (unit === undefined) return;
      units.splice(units.indexOf(unit), 1);
      plan[t]!.push(unit);
      load[s]! -= weights[unit]!;
      load[t]! += weights[unit]!;
      moved.push(unit);
    }
  });
}

/**
 * Stable split (owner, 2026-11-13, #141): every unit stays on its shard of
 * the previous plan, so the shard keeps its cached results; new units go
 * onto the lightest shard, heaviest first (equal weights by name). Only a
 * shard above tolerance times the mean gives units away. Without a
 * previous plan of as many shards every unit is new, which is the greedy
 * split. Each shard lists its units sorted; the same input gives the same
 * plan.
 */
export function settle(
  weights: Record<string, number>,
  previous?: readonly (readonly string[])[],
  shards = SHARDS,
  tolerance = TOLERANCE,
): Settled {
  const known = previous?.length === shards ? previous : [];
  const settled: Settled = {
    plan: Array.from({ length: shards }, () => []),
    load: new Array<number>(shards).fill(0),
    moved: [],
    added: [],
  };
  const put = (unit: string, shard: number): void => {
    settled.plan[shard]!.push(unit);
    settled.load[shard]! += weights[unit]!;
  };
  for (const unit of Object.keys(weights)) {
    const shard = shardOf(known, unit);
    if (shard === undefined) settled.added.push(unit);
    else put(unit, shard);
  }
  settled.added.sort((a, b) => weights[b]! - weights[a]! || (a < b ? -1 : 1));
  for (const unit of settled.added) put(unit, lightest(settled.load));
  const total = settled.load.reduce((t, w) => t + w, 0);
  relieve(settled, weights, (total / shards) * tolerance);
  settled.plan.forEach((units) => units.sort());
  return settled;
}

/** The fields of a mutant the weights keep. */
function slimmed(m: Mutant): Mutant {
  const kept: Mutant = {};
  for (const field of [
    'location',
    'mutatorName',
    'replacement',
    'static',
    'duration',
  ] as const)
    if (m[field] !== undefined) Object.assign(kept, { [field]: m[field] });
  return kept;
}

/** The weights of a report: per file its mutants with place, kind and time only. */
export function slim(report: Report | undefined): Report {
  const files: Report['files'] = {};
  for (const [file, f] of Object.entries(report?.files ?? {}))
    files[file] = { mutants: f.mutants.map(slimmed) };
  return { files };
}

/**
 * The mutants of a file in a new run, a mutant without a time with the
 * time of the same mutant in the old weights: the one at the same place
 * with the same change, else (its lines moved) the next old one of the
 * same kind that no new mutant has at its place, in order.
 */
function carry(now: readonly Mutant[], old: readonly Mutant[]): Mutant[] {
  const kind = (m: Mutant) => `${m.mutatorName} ${m.replacement} ${!!m.static}`;
  const exact = new Map(old.map((m) => [keyOf(m), m]));
  const placed = new Set(now.map(keyOf));
  const moved = new Map<string, Mutant[]>();
  for (const m of old.filter((o) => !placed.has(keyOf(o))))
    moved.set(kind(m), [...(moved.get(kind(m)) ?? []), m]);
  return now.map((m) => {
    const same = exact.get(keyOf(m)) ?? moved.get(kind(m))?.shift();
    return typeof m.duration !== 'number' && typeof same?.duration === 'number'
      ? { ...m, duration: same.duration }
      : m;
  });
}

/**
 * The weights after a run (owner, 2026-11-13, #141): the files of its
 * merged report, every mutant with its time in this run; a mutant the run
 * took over from an earlier one has no time in the report (StrykerJS
 * copies only status, statusReason and testsCompleted) and keeps its old
 * time. No smoothing: the latest time counts. A file of the plan that the
 * report leaves out has no mutants (Stryker reports no file without any,
 * a `types.ts`), so it is known with an empty list and weighs 0, instead of
 * being a new file in every plan (owner, 2026-11-20).
 */
export function reweigh(
  previous: Report | undefined,
  run: Report,
  planned: readonly string[] = [],
): Report {
  const files: Report['files'] = {};
  for (const [file, f] of Object.entries(run.files))
    files[file] = {
      mutants: carry(f.mutants, previous?.files[file]?.mutants ?? []).map(
        slimmed,
      ),
    };
  for (const entry of planned) {
    const { file } = entryOf(entry);
    files[file] ??= { mutants: [] };
  }
  return { files };
}

/** The Stryker configuration of shard n (1-based) of the plan. */
export function shardConfig(
  config: StrykerConfig,
  plan: readonly string[][],
  n: number,
): StrykerConfig {
  const files = plan[n - 1];
  if (!Number.isInteger(n) || !files)
    throw new Error(`No shard ${n} in a plan of ${plan.length} shards.`);
  const rest: StrykerConfig = { ...config };
  delete rest.$schema;
  return {
    ...rest,
    mutate: [...files],
    thresholds: { ...config.thresholds, break: null },
  };
}

function mutateOf(report: Report): string {
  const mutate = (report.config as { mutate?: unknown } | undefined)?.mutate;
  return Array.isArray(mutate)
    ? [...(mutate as string[])].sort().join('\n')
    : '';
}

/** Per file of a list of "mutate" entries: its line ranges, or null for all of it. */
function rangesOf(entries: readonly string[]): Map<string, Lines[] | null> {
  const result = new Map<string, Lines[] | null>();
  for (const e of entries) {
    const { file, from, to } = entryOf(e);
    if (from === undefined || to === undefined) result.set(file, null);
    else if (result.get(file) !== null)
      result.set(file, [...(result.get(file) ?? []), [from, to]]);
  }
  return result;
}

function inside(m: Mutant, ranges: Lines[] | null): boolean {
  if (!ranges) return true;
  const start = m.location?.start.line ?? 0;
  const end = m.location?.end.line ?? start;
  return ranges.some(([from, to]) => start >= from && end <= to);
}

/**
 * Only the files and lines of one shard. Stryker keeps the results of
 * every file in its incremental file, also of files it does not mutate this
 * time, and reports them again; a file that moved to another shard would
 * be reported twice, with an old result. So each shard starts from its own
 * files only, and of a file cut into ranges from the mutants in its ranges.
 */
export function prune(
  report: Report,
  entries: readonly string[],
  source: (file: string) => string | undefined = () => undefined,
): Report {
  const own = rangesOf(entries);
  const files: Report['files'] = {};
  for (const [file, f] of Object.entries(report.files)) {
    if (!own.has(file)) continue;
    const ranges = own.get(file);
    if (!ranges) files[file] = f;
    // Stryker moves the cached mutants of a changed file to their new lines
    // and reports a moved one outside the ranges again; the cached lines
    // say nothing then, so a changed cut file starts without its cache.
    else if (f.source !== undefined && f.source === source(file))
      files[file] = {
        ...f,
        mutants: f.mutants.filter((m) => inside(m, ranges)),
      };
  }
  return { ...report, files };
}

/**
 * The incremental result without the results that must run again: a
 * static mutant that is not killed (owner, 2026-11-14, #201; narrowed
 * 2026-11-30, #371 option 1) and every mutant that no test covered (#777).
 * A static mutant changes code that runs when its module loads, so it has
 * no coverage per test and every test runs against it. StrykerJS 10.1.1
 * takes over the old result of a mutant unless a test that covers it was
 * added; a static mutant never gets one, so a test that kills it now would
 * not count when the old result is „Survived“, a timeout or an error. A
 * killed result stays: Stryker drops it itself once its killing test is
 * gone. A „NoCoverage“ result is stale when a test file moved into the
 * mutation run since (#772, literal-bounds.ts). A mutant missing from the
 * incremental file is new to Stryker and runs. Every other result stays.
 */
export function withoutStatic(report: Report): {
  report: Report;
  dropped: number;
} {
  let dropped = 0;
  const files: Report['files'] = {};
  for (const [file, f] of Object.entries(report.files)) {
    const mutants = f.mutants.filter(
      (m) =>
        m.status !== 'NoCoverage' &&
        (m.static !== true || m.status === 'Killed'),
    );
    dropped += f.mutants.length - mutants.length;
    files[file] = { ...f, mutants };
  }
  return { report: { ...report, files }, dropped };
}

/** Lines of one cut file in no shard or in two. */
function gaps(file: string, list: readonly Lines[], last?: number): string[] {
  const problems: string[] = [];
  let next = 1;
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
    if (from > next)
      problems.push(`${file}: lines ${next}-${from - 1} are in no shard`);
    if (from < next)
      problems.push(
        `${file}: lines ${from}-${Math.min(to, next - 1)} are in two shards`,
      );
    next = Math.max(next, to + 1);
  }
  if (last !== undefined && next <= last)
    problems.push(`${file}: lines ${next}-${last} are in no shard`);
  return problems;
}

/**
 * Gaps and overlaps of the files the plan cuts into ranges: together their
 * ranges must cover each such file from line 1 to its last line once.
 */
function cutProblems(
  plan: readonly string[][],
  lines?: (file: string) => number,
): string[] {
  const all = plan.flat();
  return [...cutRanges(all)].flatMap(([file, list]) => [
    ...(all.includes(file)
      ? [`${file} is in the plan whole and in ranges`]
      : []),
    ...gaps(file, list, lines?.(file)),
  ]);
}

/**
 * Problems of the shard reports against the plan; none means every shard
 * of the plan ran exactly once with exactly its entries, reported only its
 * files and, of a file cut into ranges, only mutants in its ranges, and no
 * mutant is reported twice. Stryker leaves files without mutants out of
 * its report, so each report is matched to its shard by the "mutate" list
 * it ran with. With the lines of the files, a cut file must be covered to
 * its last line.
 */
export function coverage(
  plan: readonly string[][],
  reports: readonly Report[],
  lines?: (file: string) => number,
): string[] {
  const shards = plan.map((entries) => [...entries].sort().join('\n'));
  const runs = plan.map(() => 0);
  const problems: string[] = [];
  reports.forEach((report, i) => {
    const shard = shards.indexOf(mutateOf(report));
    if (shard === -1) {
      problems.push(`report ${i + 1} ran files that are no shard of the plan`);
      return;
    }
    runs[shard]!++;
    const own = rangesOf(plan[shard]!);
    for (const [file, f] of Object.entries(report.files)) {
      if (!own.has(file)) {
        problems.push(
          `${file} is in the report of shard ${shard + 1}, not in its files`,
        );
        continue;
      }
      const outside = f.mutants.filter((m) => !inside(m, own.get(file)!));
      if (outside.length)
        problems.push(
          `${file}: ${outside.length} mutants in the report of shard ${shard + 1} are outside its lines`,
        );
    }
  });
  runs.forEach((n, i) => {
    if (n !== 1) problems.push(`shard ${i + 1} has ${n} reports`);
  });
  return [
    ...problems,
    ...cutProblems(plan, lines),
    ...duplicates(plan, reports),
  ];
}

const keyOf = (m: Mutant): string => {
  const l = m.location;
  return `${l?.start.line}:${l?.start.column}-${l?.end.line}:${l?.end.column} ${m.mutatorName} ${m.replacement}`;
};

/**
 * A file in two reports is a problem unless the plan cuts it into ranges;
 * then no mutant may be in two reports.
 */
function duplicates(
  plan: readonly string[][],
  reports: readonly Report[],
): string[] {
  const cut = new Set(cutRanges(plan.flat()).keys());
  // A whole file is reported once; a cut file once per mutant.
  const keys = (
    file: string,
    f: Report['files'][string],
  ): [string, string][] =>
    cut.has(file)
      ? f.mutants.map((m) => [
          `${file} ${keyOf(m)}`,
          `${file}: the mutant ${keyOf(m)} is in two shard reports`,
        ])
      : [[file, `${file} is in two shard reports`]];
  const seen = new Set<string>();
  const twice: string[] = [];
  for (const report of reports)
    for (const [file, f] of Object.entries(report.files))
      for (const [key, problem] of keys(file, f)) {
        if (seen.has(key)) twice.push(problem);
        seen.add(key);
      }
  return twice;
}

/**
 * One report with the files of all shards and the thresholds of
 * stryker.config.json; the mutants of a file cut into ranges are joined.
 * The test ids are numbered per shard and each shard ran with its own
 * configuration, so the merged report has neither testFiles nor config;
 * the gate needs the status of every mutant only.
 */
export function merge(
  reports: readonly Report[],
  thresholds: StrykerConfig['thresholds'],
): Report {
  const [first] = reports;
  if (!first) throw new Error('No report to merge.');
  const files: Report['files'] = {};
  for (const report of reports)
    for (const [file, f] of Object.entries(report.files)) {
      const known = files[file];
      files[file] = known
        ? { ...known, mutants: [...known.mutants, ...f.mutants] }
        : f;
    }
  const rest: Report = { ...first };
  delete rest.testFiles;
  delete rest.config;
  return { ...rest, thresholds, files };
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

function readPlan(): string[][] {
  const plan = process.env.MUTATION_PLAN;
  if (!plan) throw new Error('MUTATION_PLAN is not set.');
  return JSON.parse(plan) as string[][];
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function lastReport(): Report | undefined {
  try {
    return readJson<Report>(REPORT);
  } catch {
    return undefined;
  }
}

const read = (file: string): string => readFileSync(file, 'utf8');
const lineCount = (file: string): number => read(file).split('\n').length;

/**
 * What a plan leaves for the next one (#141): the plan that ran and the
 * weights of the mutants, kept in a cache by the gate job.
 */
export interface State {
  plan: string[][];
  weights: Report;
}

/** Whether every file record of a report has its list of mutants. */
function hasMutants(files: unknown): boolean {
  return (
    typeof files === 'object' &&
    files !== null &&
    Object.values(files).every(
      (f: unknown) =>
        typeof f === 'object' &&
        f !== null &&
        Array.isArray((f as { mutants?: unknown }).mutants),
    )
  );
}

/** A state read from JSON, or undefined when it has not the expected form. */
export function stateOf(value: unknown): State | undefined {
  const s = value as Partial<State> | null;
  const plan = s?.plan;
  // Every file record has its mutants, so weigh() never reads a broken one.
  const valid =
    Array.isArray(plan) &&
    plan.every(
      (e) => Array.isArray(e) && e.every((x) => typeof x === 'string'),
    ) &&
    hasMutants(s?.weights?.files);
  return valid ? (s as State) : undefined;
}

/** A report read from JSON, or undefined when it has not the expected form. */
export function reportOf(value: unknown): Report | undefined {
  const files: unknown = (value as Partial<Report> | null)?.files;
  return hasMutants(files) ? (value as Report) : undefined;
}

function lastState(): State | undefined {
  try {
    return stateOf(readJson<unknown>(STATE));
  } catch {
    return undefined;
  }
}

function source(state: State | undefined, report: Report | undefined): string {
  if (state)
    return 'the test time of their mutants in the weights of the last run, else the mean file';
  return report
    ? 'the test time of their mutants in the last report, else the mean file (no state)'
    : 'their lines (no state and no last report)';
}

/**
 * The plan of a run: the files weighed (a file without a weight as the mean
 * file with one), the heavy ones cut, every unit on its shard of the previous
 * plan or on the lightest, overfull shards relieved, the pieces joined. Every
 * file is in exactly one shard (or its pieces are); the same input gives the
 * same plan.
 */
export function planOf(
  files: readonly string[],
  report: Report | undefined,
  previous: readonly (readonly string[])[] | undefined,
  lines: (file: string) => number,
  source: (file: string) => string,
  shards = SHARDS,
): { whole: Record<string, number>; settled: Settled; plan: string[][] } {
  const whole = weigh(files, report, lines);
  const weights = units(whole, report, source, shards);
  const settled = settle(weights, previous, shards);
  return { whole, settled, plan: join(settled.plan) };
}

function plan(): number {
  const config = readJson<StrykerConfig>(CONFIG);
  const state = lastState();
  const report = state?.weights ?? lastReport();
  const files = mutatedFiles(config.mutate);
  const { settled, plan: shards } = planOf(
    files,
    report,
    state?.plan,
    lineCount,
    read,
  );
  writeJson(STATE, { plan: shards, weights: slim(report) } satisfies State);
  console.error(
    `${files.length} files, ${shards.length} shards, weighed by ${source(state, report)}:`,
  );
  const unweighed = files.filter((f) => !report?.files[f]);
  if (unweighed.length)
    console.error(
      `${unweighed.length} files without a weight cost as much as the mean file with a weight (their lines, when no file has one)`,
    );
  shards.forEach((s, i) => {
    const cut = s.filter((e) => entryOf(e).from !== undefined);
    console.error(
      `  shard ${i + 1}: ${s.length} entries, weight ${Math.round(settled.load[i]!)}${cut.length ? ` (${cut.join(', ')})` : ''}`,
    );
  });
  console.error(
    `${settled.added.length} new entries onto the lightest shard${settled.added.length ? `: ${settled.added.join(', ')}` : ''}`,
  );
  console.error(
    `${settled.moved.length} entries moved off a shard above ${TOLERANCE} times the mean${settled.moved.length ? `: ${settled.moved.join(', ')}` : ''}`,
  );
  console.log(JSON.stringify(shards));
  return 0;
}

/** The numbers of the shards of a plan, 1 to its length (the matrix of the jobs). */
export function shardNumbers(plan: readonly unknown[]): number[] {
  return plan.map((_, i) => i + 1);
}

function updateWeights(
  file: string | undefined,
  run: string | undefined,
): number {
  if (!file || !run) {
    console.error('Usage: mutation-shards.ts weights <state> <report>');
    return 1;
  }
  const state = stateOf(readJson<unknown>(file));
  if (!state) throw new Error(`${file} is no plan state.`);
  const weights = reweigh(
    state.weights,
    readJson<Report>(run),
    state.plan.flat(),
  );
  writeJson(file, { ...state, weights } satisfies State);
  const all = Object.values(weights.files).flatMap((f) => f.mutants);
  const timed = all.filter((m) => typeof m.duration === 'number').length;
  console.log(
    `Weights of ${all.length} mutants in ${file}, ${timed} with a time.`,
  );
  return 0;
}

function config(n: string | undefined): number {
  const shard = shardConfig(
    readJson<StrykerConfig>(CONFIG),
    readPlan(),
    Number(n),
  );
  writeJson(SHARD_CONFIG, shard);
  if (existsSync(INCREMENTAL))
    writeJson(
      INCREMENTAL,
      prune(readJson<Report>(INCREMENTAL), shard.mutate, (f) =>
        existsSync(f) ? read(f) : undefined,
      ),
    );
  console.log(
    `Shard ${n}: ${shard.mutate.length} entries in ${SHARD_CONFIG}:\n  ${shard.mutate.join('\n  ')}`,
  );
  return 0;
}

/**
 * Removes the results that must run again from an incremental file
 * (#201, #371, #777) and says what it did. Without the file it does nothing: Stryker
 * then runs every mutant anyway. A file that is no report fails, as the
 * configuration of the shard does, so a broken cache is seen.
 */
export function dropStatic(file = INCREMENTAL): string {
  if (!existsSync(file)) return `No ${file}: every mutant runs.`;
  let value: unknown;
  try {
    value = readJson<unknown>(file);
  } catch {
    value = undefined;
  }
  const report = reportOf(value);
  if (!report) throw new Error(`${file} is no Stryker report.`);
  const result = withoutStatic(report);
  writeJson(file, result.report);
  return `${result.dropped} mutants of ${file} run again.`;
}

function mergeReports(out: string | undefined, inputs: string[]): number {
  if (!out || inputs.length === 0) {
    console.error('Usage: mutation-shards.ts merge <out> <report>...');
    return 1;
  }
  const reports = inputs.map((f) => readJson<Report>(f));
  const problems = coverage(readPlan(), reports, lineCount);
  for (const p of problems) console.log(`::error::Sharded mutation run: ${p}`);
  if (problems.length) return 1;
  const { thresholds } = readJson<StrykerConfig>(CONFIG);
  writeJson(out, merge(reports, thresholds));
  console.log(`${inputs.length} shard reports merged into ${out}.`);
  return 0;
}

function main(): number {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'plan') return plan();
  if (command === 'config') return config(args[0]);
  if (command === 'merge') return mergeReports(args[0], args.slice(1));
  if (command === 'weights') return updateWeights(args[0], args[1]);
  if (command === 'numbers') {
    console.log(JSON.stringify(shardNumbers(readPlan())));
    return 0;
  }
  if (command === 'drop-static') {
    console.log(dropStatic());
    return 0;
  }
  console.error(
    'Usage: mutation-shards.ts plan | numbers | config <n> | merge <out> <report>... | weights <state> <report> | drop-static',
  );
  return 1;
}

if (import.meta.main) runCli(main);
