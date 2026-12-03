// Mapping helpers shared by the repositories: a row of better-sqlite3 to the
// plain objects of the game, and back.
import type { Levels, Queue, ResearchQueue } from '../../../core/types.ts';

export type Row = Record<string, unknown>;

const queueOf = (r: Row, p: 'bq' | 'rq'): Queue | null =>
  r[`${p}_key`] == null
    ? null
    : {
        key: r[`${p}_key`] as string,
        lvl: r[`${p}_lvl`] as number,
        start: r[`${p}_start`] as number,
        end: r[`${p}_end`] as number,
        cost: [
          r[`${p}_cost_m`] as number,
          r[`${p}_cost_c`] as number,
          r[`${p}_cost_d`] as number,
        ],
      };

/** The running research; `rq_planet` is empty for research started before #49. */
export function researchQueueOf(r: Row): ResearchQueue | null {
  const q = queueOf(r, 'rq');
  return q && r.rq_planet != null ? { ...q, planet: r.rq_planet as string } : q;
}

const QUEUE_FIELDS = [
  'key',
  'lvl',
  'start',
  'end',
  'cost_m',
  'cost_c',
  'cost_d',
] as const;

export const queueParams = (q: Queue | null, p: 'bq' | 'rq'): Row => {
  const values = q ? [q.key, q.lvl, q.start, q.end, ...q.cost] : [];
  return Object.fromEntries(
    QUEUE_FIELDS.map((f, i) => [`${p}_${f}`, values[i] ?? null]),
  );
};

export const levels = (rows: Row[], key: string, value: string): Levels =>
  Object.fromEntries(rows.map((r) => [r[key] as string, r[value] as number]));

/** What a demolition of the build queue gives back (#202); none on an upgrade. */
export const buildQueueOf = (r: Row): Queue | null => {
  const q = queueOf(r, 'bq');
  return q && r.bq_back_m != null
    ? {
        ...q,
        back: [
          r.bq_back_m as number,
          r.bq_back_c as number,
          r.bq_back_d as number,
        ],
      }
    : q;
};

/** The columns of the build queue, with what a demolition gives back (#202). */
export const buildQueueParams = (q: Queue | null): Row => ({
  ...queueParams(q, 'bq'),
  bq_back_m: q?.back?.[0] ?? null,
  bq_back_c: q?.back?.[1] ?? null,
  bq_back_d: q?.back?.[2] ?? null,
});

/**
 * A statement of a repository is prepared the first time it is used and kept
 * for the life of the repository (#480, D1; #700). It is not prepared when
 * the repository is made: a repository also reads a database of an older
 * schema (the upgrade tests), where a table of a later migration is missing.
 */
export function once<Made>(make: () => Made): () => Made {
  const held: Made[] = [];
  return () => held[0] ?? (held[0] = make());
}
