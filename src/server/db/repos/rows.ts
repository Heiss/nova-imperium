// Mapping helpers shared by the repositories: a row of better-sqlite3 to the
// plain objects of the game, and back.
import type { Statement } from 'better-sqlite3';
import type { Levels, Queue, ResearchQueue } from '../../../core/types.ts';
import type { PlanetsRow, UsersRow } from '../schema.gen.ts';

/** The parameters of a statement by their names. */
export type Params = Record<string, unknown>;

/**
 * One row of a statement, or undefined (#583): its type is a row of the
 * schema (src/server/db/schema.gen.ts), a part of one (`Pick`) or a shape
 * built from them, so a column the table does not have fails the type check.
 */
export const getRow = <R>(
  stmt: Statement,
  ...params: unknown[]
): R | undefined => stmt.get(...params) as R | undefined;

/** The number a statement counts in its column `n` (`COUNT(*) AS n`): an aggregate always has its row. */
export const countOf = (stmt: Statement, ...params: unknown[]): number =>
  getRow<{ n: number }>(stmt, ...params)!.n;

/** All rows of a statement, typed like `getRow` (#583). */
export const allRows = <R>(stmt: Statement, ...params: unknown[]): R[] =>
  stmt.all(...params) as R[];

const QUEUE_FIELDS = [
  'key',
  'lvl',
  'start',
  'end',
  'cost_m',
  'cost_c',
  'cost_d',
] as const;

/** The columns of the build queue (bq, planets) or the research (rq, users). */
type QueueColumns<P extends 'bq' | 'rq'> = Pick<
  PlanetsRow & UsersRow,
  `${P}_${(typeof QUEUE_FIELDS)[number]}`
>;

/** A queue from its columns; the key empty: none. A running queue has every column. */
function queueOf<P extends 'bq' | 'rq'>(
  r: QueueColumns<P>,
  p: P,
): Queue | null {
  const at = (field: (typeof QUEUE_FIELDS)[number]) =>
    (r as Record<string, string | number | null>)[`${p}_${field}`];
  return at('key') == null
    ? null
    : {
        key: at('key') as string,
        lvl: at('lvl') as number,
        start: at('start') as number,
        end: at('end') as number,
        cost: [
          at('cost_m') as number,
          at('cost_c') as number,
          at('cost_d') as number,
        ],
      };
}

/** The running research; `rq_planet` is empty for research started before #49. */
export function researchQueueOf(r: UsersRow): ResearchQueue | null {
  const q = queueOf(r, 'rq');
  return q && r.rq_planet != null ? { ...q, planet: r.rq_planet } : q;
}

export const queueParams = (q: Queue | null, p: 'bq' | 'rq'): Params => {
  const values = q ? [q.key, q.lvl, q.start, q.end, ...q.cost] : [];
  return Object.fromEntries(
    QUEUE_FIELDS.map((f, i) => [`${p}_${f}`, values[i] ?? null]),
  );
};

/** The levels of rows that name a key and its level, such as `key, level`. */
export const levels = <
  R extends Record<K | V, unknown>,
  K extends string,
  V extends string,
>(
  rows: readonly R[],
  key: K,
  value: V,
): Levels =>
  Object.fromEntries(rows.map((r) => [r[key] as string, r[value] as number]));

/** What a demolition of the build queue gives back (#202); none on an upgrade. */
export const buildQueueOf = (r: PlanetsRow): Queue | null => {
  const q = queueOf(r, 'bq');
  return q && r.bq_back_m != null
    ? {
        ...q,
        back: [r.bq_back_m, r.bq_back_c as number, r.bq_back_d as number],
      }
    : q;
};

/** The columns of the build queue, with what a demolition gives back (#202). */
export const buildQueueParams = (q: Queue | null): Params => ({
  ...queueParams(q, 'bq'),
  bq_back_m: q?.back?.[0] ?? null,
  bq_back_c: q?.back?.[1] ?? null,
  bq_back_d: q?.back?.[2] ?? null,
});
