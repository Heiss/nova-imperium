// The comparison of the upgrade test of a migration (#653, layer 1; owner,
// 2026-12-02): the data before and after, and only the differences the
// migration declares (`changes` of src/server/db/migration-files.ts) are
// allowed. A row that is lost, a value that changes, a column or a table that
// goes without a declaration is an error; what is new needs none. The engine
// knows nothing of where the declarations come from: it takes them as a list.
import type { Db } from '../server/db/database.ts';
import type { Change } from '../server/db/migration-files.ts';

type Record_ = Record<string, unknown>;

/** One table: its columns, the columns of its primary key and its rows. */
type Dumped = {
  columns: string[];
  primary: string[];
  records: Record_[];
};

/** The tables of a database, by name, without the record of run migrations. */
export type Dump = Map<string, Dumped>;

/** The content of every table of the database. */
export function dumpOf(database: Db): Dump {
  const dump: Dump = new Map();
  const names = database
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations' ORDER BY name`,
    )
    .all() as { name: string }[];
  for (const { name } of names) {
    const info = database
      .prepare(`SELECT name, pk FROM pragma_table_info('${name}')`)
      .all() as { name: string; pk: number }[];
    dump.set(name, {
      columns: info.map((column) => column.name),
      primary: info
        .filter((column) => column.pk > 0)
        .toSorted((left, right) => left.pk - right.pk)
        .map((column) => column.name),
      records: database.prepare(`SELECT * FROM "${name}"`).all() as Record_[],
    });
  }
  return dump;
}

/** A value as text, for a comparison and a message (a blob by its bytes). */
const show = (value: unknown): string =>
  value instanceof Uint8Array
    ? `x'${Buffer.from(value).toString('hex')}'`
    : (JSON.stringify(value) ?? 'undefined');

const identify = (record: Record_, columns: readonly string[]): string =>
  columns.map((column) => show(record[column])).join('|');

/** The columns of a row as a small object, for a message. */
const named = (record: Record_, columns: readonly string[]): string =>
  show(Object.fromEntries(columns.map((column) => [column, record[column]])));

/** The columns that go without a declaration. */
function columnProblems(
  table: string,
  before: Dumped,
  after: Dumped,
  declared: readonly Change[],
): string[] {
  const dropped = declared
    .filter((change) => change.kind === 'drop')
    .flatMap((change) => change.columns ?? []);
  return before.columns
    .filter(
      (column) => !after.columns.includes(column) && !dropped.includes(column),
    )
    .map(
      (column) =>
        `${table}: the column ${column} is gone; declare { table: '${table}', kind: 'drop', columns: ['${column}'] }.`,
    );
}

/** The rows of `before` that `after` lacks, and those whose values differ. */
function matched(
  before: readonly Record_[],
  after: readonly Record_[],
  identity: readonly string[],
  compared: readonly string[],
): { lost: string[]; changed: string[] } {
  const there = new Map<string, Record_[]>();
  for (const record of after) {
    const found = identify(record, identity);
    there.set(found, [...(there.get(found) ?? []), record]);
  }
  const lost: string[] = [];
  const changed: string[] = [];
  for (const record of before) {
    const match = there.get(identify(record, identity))?.shift();
    if (!match) lost.push(named(record, identity));
    else if (identify(record, compared) !== identify(match, compared))
      changed.push(
        `${compared.filter((column) => show(record[column]) !== show(match[column])).join(', ')} of ${named(record, identity)}`,
      );
  }
  return { lost, changed };
}

/**
 * The rows that are lost or changed without a declaration. A row is found by
 * its primary key (or the declared one) and its other values that may not
 * change are compared; a table without a key finds a row by all of those.
 */
function rowProblems(
  table: string,
  before: Dumped,
  after: Dumped,
  declared: readonly Change[],
): string[] {
  const free = declared
    .filter((change) => change.kind === 'transform')
    .flatMap((change) => change.columns ?? []);
  const common = before.columns.filter((column) =>
    after.columns.includes(column),
  );
  const compared = common.filter((column) => !free.includes(column));
  const wanted = declared.find((change) => change.key)?.key ?? before.primary;
  const usable =
    wanted.length > 0 && wanted.every((column) => common.includes(column));
  const { lost, changed } = matched(
    before.records,
    after.records,
    usable ? wanted : compared,
    compared,
  );
  const removes = declared.some((change) => change.kind === 'remove');
  return [
    ...(lost.length > 0 && !removes
      ? [
          `${table}: ${lost.length} rows are lost, for example ${lost[0]}; declare { table: '${table}', kind: 'remove' } if the migration removes them on purpose.`,
        ]
      : []),
    ...(changed.length > 0
      ? [
          `${table}: ${changed.length} rows have other values, for example ${changed[0]}; declare { table: '${table}', kind: 'transform', columns: [...] } for what changes on purpose.`,
        ]
      : []),
  ];
}

/**
 * Why the upgrade from `before` to `after` is not what `declared` allows:
 * one line per table and kind of difference, none when it is.
 */
export function unexplained(
  before: Dump,
  after: Dump,
  declared: readonly Change[],
): string[] {
  const problems: string[] = [];
  for (const [table, content] of before) {
    const mine = declared.filter((change) => change.table === table);
    const renamed = mine.find((change) => change.kind === 'rename');
    const target = after.get(renamed?.into ?? table);
    if (target) {
      problems.push(
        ...columnProblems(table, content, target, mine),
        ...rowProblems(table, content, target, mine),
      );
    } else if (
      !mine.some((change) => change.kind === 'drop' && !change.columns)
    )
      problems.push(
        `${table}: the table is gone; declare { table: '${table}', kind: 'drop' } or a rename.`,
      );
  }
  for (const change of declared)
    if (!before.has(change.table))
      problems.push(
        `${change.table}: declared (${change.kind}), but the table does not exist before the migration.`,
      );
  return problems;
}
