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
export const tablesOf = (database: Db): string[] =>
  (
    database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations' ORDER BY name",
      )
      .pluck()
      .all() as string[]
  ).filter((name) => name !== 'users');

type Seeded = Map<string, Map<string, unknown>>;

export const linksOf = (database: Db, table: string): Link[] =>
  database.pragma(`foreign_key_list(${table})`) as Link[];
const columnsOf = (database: Db, table: string): Column[] =>
  (database.pragma(`table_xinfo(${table})`) as Column[]).filter(
    (entry) => entry.hidden === 0,
  );

/** Whether every parent of a required link is a player, the table itself or seeded. */
const parentsReady = (database: Db, table: string, seeded: Seeded): boolean => {
  const columns = columnsOf(database, table);
  return linksOf(database, table).every(
    (line) =>
      line.table === 'users' ||
      line.table === table ||
      !columns.find((entry) => entry.name === line.from)!.notnull ||
      seeded.has(line.table),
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
  database: Db,
  table: string,
  seeded: Seeded,
  player: string,
  holder: Holder,
): Map<string, unknown> {
  const columns = columnsOf(database, table);
  const links = linksOf(database, table);
  const record = new Map(
    columns.map((entry) => [
      entry.name,
      valueOf(
        table,
        entry,
        links.find((line) => line.from === entry.name),
        seeded,
        player,
        holder,
      ),
    ]),
  );
  // A single INTEGER key is the rowid itself; any other table gets its rowid set.
  const keys = columns.filter((entry) => entry.pk > 0);
  const alias = keys.length === 1 && keys[0]?.type.toUpperCase() === 'INTEGER';
  const names = [...(alias ? [] : ['rowid']), ...record.keys()];
  const values = [...(alias ? [] : [MARK]), ...record.values()];
  database
    .prepare(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    )
    .run(...values);
  return record;
}

/**
 * One marked row in every table but `users` (the real players are the
 * parents): text, numbers and blobs by the type of the column; a link to a
 * parent row names the marked row of the parent, a link to a player the first
 * player. Checks are off while the rows are written.
 */
export function seedMarkers(
  database: Db,
  player: string,
  holder: Holder = () => undefined,
): void {
  database.pragma('foreign_keys = OFF');
  database.pragma('ignore_check_constraints = ON');
  const seeded: Seeded = new Map();
  const pending = new Set(tablesOf(database));
  while (pending.size) {
    const table = [...pending].find((token) =>
      parentsReady(database, token, seeded),
    );
    if (!table)
      throw new Error(`Foreign keys of ${[...pending]} run in a ring.`);
    pending.delete(table);
    seeded.set(table, seedTable(database, table, seeded, player, holder));
  }
  database.pragma('ignore_check_constraints = OFF');
  database.pragma('foreign_keys = ON');
}

/** The tables whose marked row is still there. */
export const survivors = (database: Db): string[] =>
  tablesOf(database).filter(
    (table) =>
      database.prepare(`SELECT 1 FROM ${table} WHERE rowid = ?`).get(MARK) !==
      undefined,
  );
