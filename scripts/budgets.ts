// The budgets of speed and size (#555; owner, 2026-12-01): the cost of a state
// build of a fixed synthetic universe and the size of the client bundle, as
// ratchets in the CI. A change worse than its budget turns the CI red; a
// budget may only fall, and raising it needs the owner.
//
// The budgets are in `budgets.json`:
//   state    what one `stateFor` costs in the universe of
//            src/server/game/state-budget.test.ts: the statements it prepares
//            and runs and the planets and research it settles, without and
//            with a shown system, and the milliseconds (checked by that test)
//   image    the compressed bytes of the layers of the runtime image and of an
//            update (scripts/image-layers.ts, checked in the Docker job)
//   sql      the distinct SQL texts of a played session, counted by
//            src/server/db/repos/sql-texts.test.ts
//   bundle   the gzip size of every script and style of the build, by its
//            name without the hash
//
//   node scripts/budgets.ts bundle [dir]     the build (dist/public) against
//        the bundle budgets, +2 % [V]
//   node scripts/budgets.ts measure [dir]    the sizes of the build as JSON,
//        for budgets.json
//   node scripts/budgets.ts ratchet <base>   no budget above its value on the
//        base; a raise needs the label owner-review [V] (from PR_LABELS)
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { runCli } from './cli.ts';

/** The file of the budgets. */
export const BUDGET_FILE = 'budgets.json';

/** The label with which the owner raises a budget [V]. */
export const OWNER_LABEL = 'owner-review';

/** How much a file of the bundle may be above its budget [V]. */
export const TOLERANCE = 0.02;

/** What one state build costs. */
export interface StateCost {
  prepares: number;
  statements: number;
  settles: number;
}

export interface Budgets {
  state: {
    /** The state without a shown system. */
    plain: StateCost;
    /** The state with a shown system of the Sternenkarte. */
    shown: StateCost;
    /** The same in the heavier universe: fleets, reports and chat (owner, 2026-12-01). */
    heavy: StateCost;
    /** The median of 5 builds with a shown system, in milliseconds, checked with a wide margin. */
    ms: number;
    /** The same in the heavier universe. */
    heavyMs: number;
  };
  /**
   * The runtime image (#484, owner, 2026-12-03; the ratchet of #587), in
   * compressed bytes of layers, measured on the four layers of the Dockerfile.
   * The check (scripts/image-layers.ts) allows 10 % above the value.
   */
  image: {
    /** All layers of the image. */
    fullBytes: number;
    /** The layers a release that changes the application and Debian's libraries pulls against the last one. */
    updateBytes: number;
  };
  /**
   * The distinct SQL texts the repositories prepare in the session of
   * src/server/db/repos/sql-texts.test.ts (owner, 2026-12-03, #699: the cache
   * of the statements by text stays on the condition that their number is
   * counted and its growth bounded). The count is exact.
   */
  sql: { texts: number };
  /** Gzip bytes by the name of the file without its hash. */
  bundle: Record<string, number>;
  /** The time of the CI of a pull request (#655). */
  ciTime: {
    /** The median wall time of the last green runs, in minutes [V]; scripts/ci-timing.ts. */
    prMinutes: number;
  };
}

/** The name of a file of the build without the hash of a chunk. */
export const chunkName = (file: string): string =>
  file.replace(/(?:-[\w-]{8}|\.[0-9a-f]{16})(?=\.(?:js|css)$)/, '');

function filesOf(dir: string, under = ''): string[] {
  return readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap(
    (e) => {
      const rel = under ? `${under}/${e.name}` : e.name;
      if (e.isDirectory()) return filesOf(dir, rel);
      return /\.(?:js|css)$/.test(e.name) ? [rel] : [];
    },
  );
}

/** The gzip size of every script and style below `dir`, by its name without the hash. */
export function measureBundle(dir: string): Record<string, number> {
  const sizes: Record<string, number> = {};
  const seen = new Map<string, string>();
  for (const file of filesOf(dir).sort()) {
    const name = chunkName(file);
    // Two files with one name would hide one of them from the budget.
    const other = seen.get(name);
    if (other)
      throw new Error(
        `Two files of the build are called ${name}: ${other}, ${file}.`,
      );
    seen.set(name, file);
    sizes[name] = gzipSync(readFileSync(path.join(dir, file))).length;
  }
  return sizes;
}

/** The state costs below their budget: the counts are exact, so any drop fails (review of #652). */
export function stateLoose(
  measured: Readonly<Record<'plain' | 'shown' | 'heavy', StateCost>>,
  budget: Budgets['state'],
): string[] {
  const out: string[] = [];
  for (const kind of ['plain', 'shown', 'heavy'] as const)
    for (const key of ['prepares', 'statements', 'settles'] as const)
      if (measured[kind][key] < budget[kind][key])
        out.push(
          `state.${kind}.${key}: ${measured[kind][key]}, below its budget of ${budget[kind][key]}: copy the numbers state-budget.test.ts logs into ${BUDGET_FILE}.`,
        );
  return out;
}

/** The files of the build above their budget or without one. */
export function bundleFailures(
  measured: Readonly<Record<string, number>>,
  budget: Readonly<Record<string, number>>,
): string[] {
  const out: string[] = [];
  for (const [file, size] of Object.entries(measured)) {
    const most = budget[file];
    if (most === undefined)
      out.push(
        `${file}: ${size} bytes gzip and no budget; add it to ${BUDGET_FILE}.`,
      );
    else if (size > Math.floor(most * (1 + TOLERANCE)))
      out.push(
        `${file}: ${size} bytes gzip, above its budget of ${most} (+2 %).`,
      );
    // A budget only falls, like a ratchet: one far above the build must be
    // lowered, or it would let the file grow back unseen (review of #652).
    else if (size < Math.ceil(most * (1 - TOLERANCE)))
      out.push(
        `${file}: ${size} bytes gzip, below its budget of ${most} by more than 2 %: lower it with \`node scripts/budgets.ts measure\`.`,
      );
  }
  return out;
}

const sum = (sizes: Readonly<Record<string, number>>): number =>
  Object.values(sizes).reduce((a, b) => a + b, 0);

/** The budgets of `now` that are above those of `base`. */
export function raises(now: Budgets, base: Budgets): string[] {
  const out: string[] = [];
  const rise = (name: string, to: number, from: number | undefined): void => {
    if (from !== undefined && to > from)
      out.push(`${name} rises from ${from} to ${to}.`);
  };
  for (const kind of ['plain', 'shown', 'heavy'] as const)
    for (const key of ['prepares', 'statements', 'settles'] as const)
      rise(
        `state.${kind}.${key}`,
        now.state[kind][key],
        base.state[kind]?.[key],
      );
  rise('image.fullBytes', now.image.fullBytes, base.image?.fullBytes);
  rise('image.updateBytes', now.image.updateBytes, base.image?.updateBytes);
  rise('sql.texts', now.sql.texts, base.sql?.texts);
  rise('state.ms', now.state.ms, base.state.ms);
  rise('state.heavyMs', now.state.heavyMs, base.state.heavyMs);
  rise('ciTime.prMinutes', now.ciTime.prMinutes, base.ciTime?.prMinutes);
  for (const [file, size] of Object.entries(now.bundle))
    rise(`bundle ${file}`, size, base.bundle[file]);
  // A new file is fine while the bundle as a whole does not grow: a chunk
  // split off app.js.
  const added = Object.keys(now.bundle).some((f) => !(f in base.bundle));
  if (added) rise('the bundle in total', sum(now.bundle), sum(base.bundle));
  return out;
}

/** The failure of the ratchet, or null when it passes. */
export function ratchetFailure(
  now: Budgets,
  base: Budgets | undefined,
  labels: readonly string[],
): string | null {
  if (!base) return null;
  const up = raises(now, base);
  if (!up.length || labels.includes(OWNER_LABEL)) return null;
  return `${up.join(' ')} A budget may only fall; raising it needs the owner (label ${OWNER_LABEL}).`;
}

/** The budgets of the base, or undefined while it has no file of them. */
function baseBudgets(base: string): Budgets | undefined {
  const shown = spawnSync(
    'git',
    ['cat-file', 'blob', `${base}:${BUDGET_FILE}`],
    {
      encoding: 'utf8',
    },
  );
  return shown.status === 0 ? (JSON.parse(shown.stdout) as Budgets) : undefined;
}

export const readBudgets = (file = BUDGET_FILE): Budgets =>
  JSON.parse(readFileSync(file, 'utf8')) as Budgets;

function report(failures: readonly string[], fine: string): number {
  for (const f of failures) console.error(f);
  if (!failures.length) console.log(fine);
  return failures.length ? 1 : 0;
}

function main(): number {
  const [command, arg] = process.argv.slice(2);
  const dir = arg ?? 'dist/public';
  if (command === 'measure') {
    console.log(JSON.stringify(measureBundle(dir), null, 2));
    return 0;
  }
  if (command === 'bundle')
    return report(
      bundleFailures(measureBundle(dir), readBudgets().bundle),
      'Every file of the bundle is within its budget.',
    );
  if (command === 'ratchet' && arg) {
    const failure = ratchetFailure(
      readBudgets(),
      baseBudgets(arg),
      (process.env.PR_LABELS ?? '').split(','),
    );
    return report(failure ? [failure] : [], 'No budget rises.');
  }
  console.error(
    'usage: budgets.ts bundle [dir] | measure [dir] | ratchet <base>',
  );
  return 2;
}

if (import.meta.main) runCli(main);
