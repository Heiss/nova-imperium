// One marked row in every table of the schema (#317, #578): the round
// reset and the deletion of an account are tested on it, so a table a
// feature adds is seeded and checked without a line in either test.
import type { Db } from '../server/db/database.ts';

/** The rowid of the marked row of every table. */
const MARK = 424242;

interface Column {
  name: string;
  type: string;
  notnull: number;
  pk: number;
  hidden: number;
}
export interface Link {
  table: string;
  from: string;
  to: string | null;
}

/** The tables of the schema the app owns (not the engine's own, not the migration history). */
export const tablesOf = (db: Db): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations' ORDER BY name",
      )
      .pluck()
      .all() as string[]
  ).filter((name) => name !== 'users');

type Seeded = Map<string, Map<string, unknown>>;

export const linksOf = (db: Db, table: string): Link[] =>
  db.pragma(`foreign_key_list(${table})`) as Link[];
const columnsOf = (db: Db, table: string): Column[] =>
  (db.pragma(`table_xinfo(${table})`) as Column[]).filter(
    (c) => c.hidden === 0,
  );

/** Whether every parent of a required link is a player, the table itself or seeded. */
const parentsReady = (db: Db, table: string, seeded: Seeded): boolean => {
  const columns = columnsOf(db, table);
  return linksOf(db, table).every(
    (l) =>
      l.table === 'users' ||
      l.table === table ||
      !columns.find((c) => c.name === l.from)!.notnull ||
      seeded.has(l.table),
  );
};

/**
 * The value a test gives a column that holds the player without a foreign
 * key (#578), or undefined for the rule of its link or its type.
 */
export type Holder = (table: string, column: string) => unknown;

/** The value of a column of the marked row, by its link or its type. */
function valueOf(
  table: string,
  column: Column,
  link: Link | undefined,
  seeded: Seeded,
  player: string,
  holder: Holder,
): unknown {
  if (link?.table === 'users') return player;
  const held = holder(table, column.name);
  if (held !== undefined) return held;
  if (link) return seeded.get(link.table)?.get(link.to ?? 'id') ?? null;
  return byType(table, column);
}

/** The value of a column without a link, by its type. */
function byType(table: string, column: Column): unknown {
  const type = column.type.toUpperCase();
  if (type === 'TEXT') return `m_${table}_${column.name}`;
  if (type === 'REAL') return 1.5;
  if (type === 'BLOB') return Buffer.from([0]);
  return MARK;
}

/** Writes the marked row of a table and returns its values by column. */
function seedTable(
  db: Db,
  table: string,
  seeded: Seeded,
  player: string,
  holder: Holder,
): Map<string, unknown> {
  const columns = columnsOf(db, table);
  const links = linksOf(db, table);
  const row = new Map(
    columns.map((c) => [
      c.name,
      valueOf(
        table,
        c,
        links.find((l) => l.from === c.name),
        seeded,
        player,
        holder,
      ),
    ]),
  );
  // A single INTEGER key is the rowid itself; any other table gets its rowid set.
  const keys = columns.filter((c) => c.pk > 0);
  const alias = keys.length === 1 && keys[0]?.type.toUpperCase() === 'INTEGER';
  const names = [...(alias ? [] : ['rowid']), ...row.keys()];
  const values = [...(alias ? [] : [MARK]), ...row.values()];
  db.prepare(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
  ).run(...values);
  return row;
}

/**
 * One marked row in every table but `users` (the real players are the
 * parents): text, numbers and blobs by the type of the column; a link to a
 * parent row names the marked row of the parent, a link to a player the first
 * player. Checks are off while the rows are written.
 */
export function seedMarkers(
  db: Db,
  player: string,
  holder: Holder = () => undefined,
): void {
  db.pragma('foreign_keys = OFF');
  db.pragma('ignore_check_constraints = ON');
  const seeded: Seeded = new Map();
  const pending = new Set(tablesOf(db));
  while (pending.size) {
    const table = [...pending].find((t) => parentsReady(db, t, seeded));
    if (!table)
      throw new Error(`Foreign keys of ${[...pending]} run in a ring.`);
    pending.delete(table);
    seeded.set(table, seedTable(db, table, seeded, player, holder));
  }
  db.pragma('ignore_check_constraints = OFF');
  db.pragma('foreign_keys = ON');
}

/** The tables whose marked row is still there. */
export const survivors = (db: Db): string[] =>
  tablesOf(db).filter(
    (table) =>
      db.prepare(`SELECT 1 FROM ${table} WHERE rowid = ?`).get(MARK) !==
      undefined,
  );
