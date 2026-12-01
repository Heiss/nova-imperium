// The column maps (#583, owner, 2026-12-01): the statements they build, and
// for every map of the repositories its columns against the schema: what a
// map does not write it names as written elsewhere, so a new column of a
// table fails here until its map has it.
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../database.ts';
import {
  COLUMN_MAPS,
  type ColumnMap,
  insertSql,
  paramsOf,
  upsert,
  upsertSql,
  writtenColumns,
} from './column-map.ts';
import { REPOSITORIES } from './repositories.gen.ts';

interface Item {
  id: string;
  at: number;
  n: number;
  note?: string;
}

/** A table of the test, written through a map of the same shape. */
const ITEMS = {
  table: 'items',
  key: ['id'],
  write: {
    id: (o: Item) => o.id,
    at: (o: Item) => o.at,
    n: (o: Item) => o.n,
    note: (o: Item) => o.note,
  },
  kept: ['at'],
  optional: ['note'],
  merge: { n: 'n + excluded.n' },
} as unknown as ColumnMap<'settings', Item>;

describe('the statements of a column map (#583)', () => {
  it('insert with a column list and update every written column that is no key and not kept', () => {
    expect(insertSql(ITEMS)).toBe(
      'INSERT INTO items (id, at, n, note) VALUES (@id, @at, @n, @note)',
    );
    expect(upsertSql(ITEMS, { id: 'a', at: 1, n: 2 })).toBe(
      'INSERT INTO items (id, at, n) VALUES (@id, @at, @n) ON CONFLICT(id) DO UPDATE SET n = n + excluded.n',
    );
    expect(upsertSql(ITEMS, { id: 'a', at: 1, n: 2, note: 'x' })).toBe(
      'INSERT INTO items (id, at, n, note) VALUES (@id, @at, @n, @note) ON CONFLICT(id) DO UPDATE SET n = n + excluded.n, note = excluded.note',
    );
    expect(paramsOf(ITEMS, { id: 'a', at: 1, n: 2 })).toEqual({
      id: 'a',
      at: 1,
      n: 2,
    });
    expect(writtenColumns(ITEMS)).toEqual(['id', 'at', 'n', 'note']);
  });

  it('write a new row, and the changes of an existing one, as the map says', () => {
    const db = openDatabase(':memory:');
    db.exec(
      'CREATE TABLE items (id TEXT PRIMARY KEY, at INTEGER NOT NULL, n INTEGER NOT NULL, note TEXT) STRICT',
    );
    upsert(db, ITEMS, { id: 'a', at: 1, n: 2 });
    upsert(db, ITEMS, { id: 'a', at: 9, n: 3, note: 'x' });
    upsert(db, ITEMS, { id: 'a', at: 9, n: 1 });
    expect(db.prepare('SELECT * FROM items').all()).toEqual([
      { id: 'a', at: 1, n: 6, note: 'x' },
    ]);
    db.close();
  });
});

describe('every column map of the repositories against the schema (#583)', () => {
  // The repositories define their maps when they are loaded.
  expect(REPOSITORIES.length).toBeGreaterThan(0);
  const db = openDatabase(':memory:');
  const columnsOf = (table: string): string[] =>
    db
      .prepare('SELECT name FROM pragma_table_info(?)')
      .pluck()
      .all(table) as string[];

  it('writes every column of its table or names it as written elsewhere, never both', () => {
    expect(COLUMN_MAPS.length).toBeGreaterThan(10);
    for (const map of COLUMN_MAPS) {
      const written = writtenColumns(map);
      const elsewhere = map.elsewhere ?? [];
      expect(
        [...written, ...elsewhere].sort(),
        `${map.table}: the columns of the map`,
      ).toEqual(columnsOf(map.table).sort());
      expect(
        written.filter((c) => elsewhere.includes(c)),
        map.table,
      ).toEqual([]);
    }
  });

  it('names as key, kept, optional and merged only columns it writes', () => {
    for (const map of COLUMN_MAPS) {
      const written = writtenColumns(map);
      for (const c of [
        ...map.key,
        ...(map.kept ?? []),
        ...(map.optional ?? []),
        ...Object.keys(map.merge ?? {}),
      ])
        expect(written, `${map.table}.${c}`).toContain(c);
      expect(map.key.length, map.table).toBeGreaterThan(0);
    }
  });

  it('has one map per table', () => {
    const tables = COLUMN_MAPS.map((m) => m.table);
    expect(new Set(tables).size).toBe(tables.length);
  });
});
