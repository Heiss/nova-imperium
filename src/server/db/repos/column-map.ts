// One column map per table (#583, owner, 2026-12-01): which value of an
// object of the game each column of the table takes, written once. It builds
// the statements that write the object (INSERT with a column list, and the
// upsert whose SET names every column it writes), so a column can no longer
// be missing from `ON CONFLICT … SET`. The map reads the row back with its
// `read`. A test compares the columns of every map with `PRAGMA table_info`:
// what the map does not write it names as written elsewhere.
import type { Db } from '../database.ts';
import type { Tables } from '../schema.gen.ts';

/** A column of the table `T`. */
export type Column<T extends keyof Tables> = keyof Tables[T] & string;

export interface ColumnMap<T extends keyof Tables, O, R = O> {
  readonly table: T;
  /** The columns of the conflict of the upsert: the primary key, as a rule. */
  readonly key: readonly Column<T>[];
  /** The value each written column takes from the object. */
  readonly write: {
    readonly [C in Column<T>]?: (o: O) => Tables[T][C] | undefined;
  };
  /**
   * Written only while the object has a value for it, else the column keeps
   * its default: what only some objects have (the aim of a missile, #54).
   */
  readonly optional?: readonly Column<T>[];
  /** Written by the insert and kept by an update (the time of creation). */
  readonly kept?: readonly Column<T>[];
  /**
   * The update of a column other than taking the new value, as SQL over the
   * old value and `excluded` (an amount that adds up, #45).
   */
  readonly merge?: { readonly [C in Column<T>]?: string };
  /** The columns another statement writes, or the default; the test checks them. */
  readonly elsewhere?: readonly Column<T>[];
  /** The object of a row, as far as the row holds it. */
  readonly read?: (row: Tables[T]) => R;
}

/** Every map that was defined, for the test of the columns (#583). */
export const COLUMN_MAPS: ColumnMap<keyof Tables, never, unknown>[] = [];

/** A map of a table, known to the test that compares it with the schema. */
export function columnMap<T extends keyof Tables, O, R = O>(
  map: ColumnMap<T, O, R>,
): ColumnMap<T, O, R> {
  COLUMN_MAPS.push(map as unknown as ColumnMap<keyof Tables, never, unknown>);
  return map;
}

/**
 * The columns the map writes, in the order of its `write`; for an object,
 * without the optional ones it has no value for.
 */
export const writtenColumns = <T extends keyof Tables, O, R>(
  map: ColumnMap<T, O, R>,
  o?: O,
): Column<T>[] =>
  (Object.keys(map.write) as Column<T>[]).filter(
    (c) =>
      o === undefined ||
      !map.optional?.includes(c) ||
      map.write[c]!(o) !== undefined,
  );

/** `INSERT INTO table (a, b) VALUES (@a, @b)`, for an object without its missing optional columns. */
export function insertSql<T extends keyof Tables, O, R>(
  map: ColumnMap<T, O, R>,
  o?: O,
): string {
  const columns = writtenColumns(map, o);
  return `INSERT INTO ${map.table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`;
}

/** The insert, and on a conflict of the key the update of every other written column. */
export function upsertSql<T extends keyof Tables, O, R>(
  map: ColumnMap<T, O, R>,
  o?: O,
): string {
  const updated = writtenColumns(map, o).filter(
    (c) => !map.key.includes(c) && !map.kept?.includes(c),
  );
  const set = updated.map((c) => `${c} = ${map.merge?.[c] ?? `excluded.${c}`}`);
  return `${insertSql(map, o)} ON CONFLICT(${map.key.join(', ')}) DO UPDATE SET ${set.join(', ')}`;
}

/** The named parameters of the statements for the object. */
export function paramsOf<T extends keyof Tables, O, R>(
  map: ColumnMap<T, O, R>,
  o: O,
): Record<string, unknown> {
  return Object.fromEntries(
    writtenColumns(map, o).map((c) => [c, map.write[c]!(o)]),
  );
}

/** Writes the object: a new row, or the changes of the existing one. */
export function upsert<T extends keyof Tables, O, R>(
  db: Db,
  map: ColumnMap<T, O, R>,
  o: O,
): void {
  db.prepare(upsertSql(map, o)).run(paramsOf(map, o));
}

/**
 * The map of a table whose object is its row (#583): each column takes the
 * field of the same name.
 */
export function rowMap<T extends keyof Tables>(
  table: T,
  key: readonly Column<T>[],
  columns: readonly Column<T>[],
): ColumnMap<T, Tables[T]> {
  return columnMap({
    table,
    key,
    write: Object.fromEntries(
      columns.map((c) => [c, (row: Tables[T]) => row[c]]),
    ) as ColumnMap<T, Tables[T]>['write'],
  });
}
