// Property-based upgrade tests of the migrations: a generator of valid data
// for any schema version, derived from the schema itself (column types,
// NOT NULL, foreign keys and the CHECK forms `x IN (...)` and `x = n`). Rows
// that SQLite rejects (UNIQUE, NOCASE, partial indexes, other CHECKs) are
// skipped, so every generated database is one the server could have written.
import Database, { type Statement } from 'better-sqlite3';
import fc from 'fast-check';
import ts from 'typescript';
import { migrate, type Db } from '../server/db/database.ts';
import { MIGRATIONS, type Migration } from '../server/db/schema.ts';
import { statementCache } from './statement-cache.ts';

type Value = string | number | Uint8Array | null;
type Ref = { table: string; column: string };
type Column = {
  name: string;
  type: string;
  notNull: boolean;
  allowed?: readonly Value[];
  ref?: Ref;
};
export type Table = { name: string; columns: Column[] };
/** Per table, the generated rows; a foreign key holds an index into the parent rows. */
export type Plan = Record<string, Record<string, Value>[]>;

// The migrated empty database per list of migrations and version: the
// property tests ask for the same version for every generated case, and
// migrating from nothing each time makes the cost grow with the version.
const emptyAt = new WeakMap<readonly Migration[], Map<number, Buffer>>();

/** An empty database with foreign keys on, at schema version `version`. */
export function databaseAt(
  version: number,
  migrations: readonly Migration[] = MIGRATIONS,
): Db {
  const versions = emptyAt.get(migrations) ?? new Map<number, Buffer>();
  emptyAt.set(migrations, versions);
  let kept = versions.get(version);
  if (!kept) {
    const fresh = new Database(':memory:');
    fresh.pragma('foreign_keys = ON');
    migrate(fresh, migrations.slice(0, version));
    kept = fresh.serialize();
    fresh.close();
    versions.set(version, kept);
  }
  const db = new Database(kept);
  db.pragma('foreign_keys = ON');
  return db;
}

/**
 * The migrations up to and including `id`, so an upgrade test names its
 * migration by ID and not by its place in the list (#213).
 */
export function migrationsThrough(
  id: string,
  migrations: readonly Migration[] = MIGRATIONS,
): Migration[] {
  const end = migrations.findIndex((m) => m.id === id);
  if (end === -1) throw new Error(`No migration ${id}.`);
  return migrations.slice(0, end + 1);
}

/**
 * The place (from 1) in the list of the migration numbered `n` before #213.
 * A new migration may sort between the numbered ones while they are
 * unreleased, so their upgrade tests use this and not `n` itself.
 */
export function placeOf(
  n: number,
  migrations: readonly Migration[] = MIGRATIONS,
): number {
  const i = migrations.findIndex((m) => m.number === n);
  if (i === -1) throw new Error(`No migration number ${n}.`);
  return i + 1;
}

/** The migrations up to and including the one numbered `n` before #213. */
export const throughNumber = (
  n: number,
  migrations: readonly Migration[] = MIGRATIONS,
): Migration[] => migrations.slice(0, placeOf(n, migrations));

const literal = (s: string): Value => {
  const t = s.trim();
  return t.startsWith("'") ? t.slice(1, -1).replaceAll("''", "'") : Number(t);
};

/** Allowed values from `CHECK (col IN (...))` and `CHECK (col = n)`. */
function allowedValues(sql: string): Map<string, Value[]> {
  const allowed = new Map<string, Value[]>();
  for (const m of sql.matchAll(/CHECK \((\w+) IN \(([^)]*)\)\)/g))
    allowed.set(m[1]!, m[2]!.split(',').map(literal));
  for (const m of sql.matchAll(/CHECK \((\w+) = (-?\d+)\)/g))
    allowed.set(m[1]!, [Number(m[2])]);
  return allowed;
}

type ColumnInfo = { name: string; type: string; notnull: number; pk: number };
type ForeignKey = { table: string; from: string; to: string };

function describeTable(db: Db, name: string, sql: string): Table {
  const info = db.pragma(`table_info("${name}")`) as ColumnInfo[];
  const keys = db.pragma(`foreign_key_list("${name}")`) as ForeignKey[];
  const allowed = allowedValues(sql);
  const columns = info.map((c): Column => {
    const fk = keys.find((k) => k.from === c.name);
    return {
      name: c.name,
      type: c.type.toUpperCase(),
      notNull: c.notnull === 1 || c.pk === 1,
      allowed: allowed.get(c.name),
      ref: fk && { table: fk.table, column: fk.to },
    };
  });
  return { name, columns };
}

/** Parents before children, so foreign keys can point to inserted rows. */
function byDependencies(tables: Table[]): Table[] {
  const done = new Set<string>();
  const ordered: Table[] = [];
  const visit = (t: Table): void => {
    if (done.has(t.name)) return;
    done.add(t.name);
    for (const c of t.columns) {
      const parent = c.ref && tables.find((p) => p.name === c.ref!.table);
      if (parent) visit(parent);
    }
    ordered.push(t);
  };
  tables.forEach(visit);
  return ordered;
}

/**
 * The tables of the game. The record of run migrations (schema_migrations,
 * #213) is left out: generated rows there would be migrations the database
 * never ran, and every migration adds a row to it.
 */
export function describeSchema(db: Db): Table[] {
  const rows = db
    .prepare(
      `SELECT name, sql FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         AND name <> 'schema_migrations' ORDER BY name`,
    )
    .all() as { name: string; sql: string }[];
  // The description follows from the CREATE statements alone, and the
  // property tests ask for the same schema for every generated case.
  const key = JSON.stringify(rows);
  let tables = described.get(key);
  if (!tables) {
    tables = byDependencies(rows.map((r) => describeTable(db, r.name, r.sql)));
    described.set(key, tables);
  }
  return tables;
}

const described = new Map<string, Table[]>();

// Values chosen to collide (NOCASE, empty, prefixes) and to stress the data.
const TEXTS = ['', 'a', 'A', 'Anna', 'anna', 'p1_1_5', 'x:y', "o'k", 'Ä', '💫'];
const INTEGERS = [0, 1, -1, 2, 2 ** 31, -(2 ** 31), Number.MAX_SAFE_INTEGER];

function valueOf(type: string): fc.Arbitrary<Value> {
  switch (type) {
    case 'INTEGER':
      return fc.oneof(fc.constantFrom(...INTEGERS), fc.integer());
    case 'REAL':
      return fc.oneof(
        fc.constantFrom(0, -0, 0.5, 1e300),
        fc.double({ noNaN: true }),
      );
    case 'BLOB':
      return fc.uint8Array({ maxLength: 8 }).map((b) => Buffer.from(b));
    default:
      return fc.oneof(fc.constantFrom(...TEXTS), fc.string({ maxLength: 12 }));
  }
}

function columnValue(c: Column): fc.Arbitrary<Value> {
  let arb: fc.Arbitrary<Value>;
  if (c.ref) arb = fc.nat({ max: 7 });
  else if (c.allowed) arb = fc.constantFrom(...c.allowed);
  else arb = valueOf(c.type);
  return c.notNull ? arb : fc.option(arb, { nil: null });
}

/** Up to `maxRows` rows per table for the given schema. */
function planOf(tables: Table[], maxRows = 6): fc.Arbitrary<Plan> {
  const perTable: Record<string, fc.Arbitrary<Record<string, Value>[]>> = {};
  for (const t of tables) {
    const row = fc.record(
      Object.fromEntries(t.columns.map((c) => [c.name, columnValue(c)])),
    );
    perTable[t.name] = fc.array(row, { maxLength: maxRows });
  }
  return fc.record(perTable);
}

function isConstraintError(error: unknown): boolean {
  return (
    error instanceof Database.SqliteError &&
    error.code.startsWith('SQLITE_CONSTRAINT')
  );
}

/** Replaces foreign key indexes by the key of an inserted parent row. */
function resolve(
  keysOf: (c: Ref) => Statement,
  t: Table,
  row: Record<string, Value>,
): Record<string, Value> | null {
  const out = { ...row };
  for (const c of t.columns) {
    if (!c.ref || out[c.name] === null) continue;
    const keys = (keysOf(c.ref).all() as Record<string, Value>[]).map(
      (r) => r.key!,
    );
    if (keys.length === 0) {
      if (c.notNull) return null;
      out[c.name] = null;
    } else out[c.name] = keys[(out[c.name] as number) % keys.length]!;
  }
  return out;
}

function tryInsert(insert: Statement, values: Record<string, Value>): void {
  try {
    insert.run(values);
  } catch (error) {
    if (!isConstraintError(error)) throw error;
  }
}

/** Inserts the plan; rows that SQLite rejects are skipped. */
export function populate(db: Db, tables: Table[], plan: Plan): void {
  // The keys of a parent table are read again for every row, with one statement.
  const selects = new Map<string, Statement>();
  const keysOf = (ref: Ref): Statement => {
    const sql = `SELECT "${ref.column}" AS key FROM "${ref.table}" ORDER BY rowid`;
    let select = selects.get(sql);
    if (!select) selects.set(sql, (select = db.prepare(sql)));
    return select;
  };
  for (const t of tables) {
    const rows = plan[t.name] ?? [];
    if (rows.length === 0) continue;
    const names = t.columns.map((c) => `"${c.name}"`).join(', ');
    const params = t.columns.map((c) => `@${c.name}`).join(', ');
    const insert = db.prepare(
      `INSERT INTO "${t.name}" (${names}) VALUES (${params})`,
    );
    for (const row of rows) {
      const values = resolve(keysOf, t, row);
      if (values) tryInsert(insert, values);
    }
  }
}

/** Schema entries and the content of every table, for comparisons. */
export function snapshot(db: Db): {
  schema: Map<string, string>;
  data: Map<string, string>;
} {
  const entries = db
    .prepare(`SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL`)
    .all() as { name: string; sql: string }[];
  const schema = new Map(entries.map((e) => [e.name, e.sql]));
  const data = new Map<string, string>();
  for (const t of describeSchema(db)) {
    const rows = db.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid`).all();
    data.set(t.name, JSON.stringify(rows));
  }
  return { schema, data };
}

/** True when the migration changed or removed anything that existed before. */
export function changesExisting(
  before: ReturnType<typeof snapshot>,
  after: ReturnType<typeof snapshot>,
): boolean {
  for (const [name, sql] of before.schema)
    if (after.schema.get(name) !== sql) return true;
  for (const [name, rows] of before.data)
    if (after.data.get(name) !== rows) return true;
  return false;
}

// A database per list of migrations and version, kept open for the cases of a
// property test: a case writes its data and runs the migration inside a
// savepoint and takes everything back, so the next case finds the database
// as the migrations left it, with its prepared statements (the migration is
// one transaction anyway, and none of them changes `foreign_keys`).
const borrowed = new WeakMap<readonly Migration[], Map<number, Db>>();

/** The database at `version` for one case, and the call that takes the case back. */
function borrow(
  version: number,
  migrations: readonly Migration[],
): { db: Db; release: () => void } {
  const versions = borrowed.get(migrations) ?? new Map<number, Db>();
  borrowed.set(migrations, versions);
  let db = versions.get(version);
  if (!db) {
    db = databaseAt(version, migrations);
    statementCache(db).on();
    versions.set(version, db);
  }
  const kept = db;
  kept.exec('SAVEPOINT upgrade_case');
  return {
    db: kept,
    release: () =>
      kept.exec(
        'ROLLBACK TO SAVEPOINT upgrade_case; RELEASE SAVEPOINT upgrade_case',
      ),
  };
}

/** Migration n on the generated data; `take` records the state before and after. */
export function upgradeWith<S>(
  n: number,
  plan: Plan,
  migrations: readonly Migration[],
  take: (db: Db) => S,
) {
  const { db, release } = borrow(n - 1, migrations);
  try {
    populate(db, describeSchema(db), plan);
    const before = take(db);
    migrate(db, migrations.slice(0, n));
    return {
      before,
      after: take(db),
      integrity: db.pragma('integrity_check', { simple: true }),
      foreignKeys: db.pragma('foreign_key_check'),
    };
  } finally {
    release();
  }
}

/** Migration n on the generated data, with the state around it. */
export function upgrade(
  n: number,
  plan: Plan,
  migrations: readonly Migration[] = MIGRATIONS,
) {
  return upgradeWith(n, plan, migrations, snapshot);
}

/**
 * Migration n on the generated data, for a property that only reads the
 * integrity and the foreign key check: no snapshot of every table before
 * and after.
 */
export function checkUpgrade(
  n: number,
  plan: Plan,
  migrations: readonly Migration[] = MIGRATIONS,
) {
  const { integrity, foreignKeys } = upgradeWith(
    n,
    plan,
    migrations,
    () => null,
  );
  return { integrity, foreignKeys };
}

/** Generated data for the schema before migration n. */
export function plansBefore(
  n: number,
  migrations: readonly Migration[] = MIGRATIONS,
): fc.Arbitrary<Plan> {
  const db = databaseAt(n - 1, migrations);
  const tables = describeSchema(db);
  db.close();
  return planOf(tables);
}

/** A migration file of an issue and the IDs it defines. */
export type MigrationFile = { issue: string; ids: readonly string[] };

/** Whether an import clause brings a value, not types only. */
function importsValue(clause: ts.ImportClause | undefined): boolean {
  if (!clause) return true; // an import without a clause: the module is loaded.
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return false;
  const bindings = clause.namedBindings;
  if (clause.name || (bindings && ts.isNamespaceImport(bindings))) return true;
  return bindings !== undefined && bindings.elements.some((e) => !e.isTypeOnly);
}

/**
 * Whether `source` imports `specifier` statically with a value: a real
 * import declaration (parsed by TypeScript, so comments and strings do not
 * count), not `import type` and not only `type` specifiers.
 */
function importsStatically(source: string, specifier: string): boolean {
  const file = ts.createSourceFile(
    'upgrade.test.ts',
    source,
    ts.ScriptTarget.Latest,
  );
  return file.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === specifier &&
      importsValue(s.importClause),
  );
}

/**
 * Why the migrations of the issue files lack their upgrade test (owner,
 * 2026-11-16, „Upgrade-Test Pflicht“): every migration of
 * `migrations/<issue>/migrations.ts` has `upgrades/<id>.test.ts`, which
 * imports its migration file statically. `readTest` gives the source of an
 * upgrade test, or undefined when it does not exist. The 20 legacy
 * migrations keep their tests as they are.
 */
export function upgradeTestViolations(
  files: readonly MigrationFile[],
  readTest: (id: string) => string | undefined,
): string[] {
  const violations: string[] = [];
  for (const { issue, ids } of files)
    for (const id of ids) {
      const test = `src/server/db/upgrades/${id}.test.ts`;
      const file = `src/server/db/migrations/${issue}/migrations.ts`;
      const source = readTest(id);
      if (source === undefined)
        violations.push(
          `Migration ${id} of ${file} has no upgrade test: add ${test}, which imports ${file} statically and checks the migration on real data (pnpm new-migration <issue> <short-name> --create writes such a test with a new migration).`,
        );
      else if (
        !importsStatically(source, `../migrations/${issue}/migrations.ts`)
      )
        violations.push(
          `${test} does not import its migration file statically: add import migrations from '../migrations/${issue}/migrations.ts'; at its top.`,
        );
    }
  return violations;
}

/**
 * The clock of SQLite in milliseconds, whole seconds, as a migration reads it
 * (`strftime('%s', 'now')`): the clock of the database, not of the test, which
 * the run of #552 fixes to another date.
 */
export const sqliteNow = (db: Db): number =>
  (
    db
      .prepare("SELECT CAST(strftime('%s', 'now') AS INTEGER) * 1000 AS t")
      .get() as { t: number }
  ).t;
