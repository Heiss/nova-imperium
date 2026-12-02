// What the deletion of an account does to each table (#578; owner,
// 2026-12-01). The module that owns a table says so next to its code, like
// its round reset: it exports under the fixed name `accountDeletion` a list
// of declarations. The list of all modules is generated
// (scripts/gen-features.ts, src/server/account-deletion.gen.ts), so
// `removeAccount` in delete-account.ts names no table; a test seeds a row of
// the deleted account in every table of the schema and requires that no row
// still holds the account unless its table keeps it until the end of the
// round (src/server/delete-account.schema.test.ts).
import { claim } from '../claim.ts';
import type { Db } from './database.ts';

/**
 * Columns that hold a player without a foreign key to `users`, and how: the
 * id, the name, the e-mail address, or a JSON body whose `participants`
 * holds the ids of the players a report names.
 */
export type Holds = Readonly<
  Record<string, 'id' | 'name' | 'email' | 'participants'>
>;

interface Common {
  /** The table; one declaration for each table of the schema. */
  table: string;
  /** Why, in a few words: read by people, not by the code. */
  why: string;
  /** The columns that hold a player without a foreign key. */
  holds?: Holds;
  /** The columns set to NULL: only a `setNull` step declares any. */
  columns?: readonly string[];
}

/** The foreign key to `users` (or to a parent row) deletes the rows. */
interface Cascade extends Common {
  how: 'cascade';
}

/**
 * The rows stay without the account: the foreign key sets its columns to
 * NULL, and `removeAccount` sets the `columns` that hold the player without
 * a foreign key to NULL too.
 */
interface SetNull extends Common {
  how: 'setNull';
}

/**
 * `removeAccount` deletes the rows `where` selects, at the place of `order`
 * among all steps (each number once), before the account itself. `where` is
 * SQL with the parameters `@id`, `@name` and `@email` of the account.
 */
interface DeleteWhere extends Common {
  how: 'deleteWhere';
  order: number;
  where: string;
}

/** The rows stay, with the account in them, until the next round empties the table. */
interface KeepUntilRoundEnd extends Common {
  how: 'keepUntilRoundEnd';
}

/** The rows stay and hold nothing of the account (or the database makes them anonymous). */
interface KeepAnonymised extends Common {
  how: 'keepAnonymised';
}

/** One declaration of what a module exports as `accountDeletion`. */
export type AccountDeletion =
  Cascade | SetNull | DeleteWhere | KeepUntilRoundEnd | KeepAnonymised;

/** The modules as the generated list gives them: `[path in src/server, accountDeletion]`. */
export type ListedDeletions = readonly (readonly [
  string,
  readonly AccountDeletion[],
])[];

const NAME = /^[a-z][a-z0-9_]*$/;

const fileOf = (name: string): string => `src/server/${name}.ts`;

/** The account as the steps see it. */
export interface Deleted {
  id: string;
  name: string;
  /** None for an account without one: `= @email` then matches no row. */
  email: string | null;
}

/**
 * Every declaration of all `modules`, each table once, each order once,
 * every name a table or column name; the steps that delete sorted by their
 * order.
 */
export function declarationsOf(
  modules: ListedDeletions,
): readonly AccountDeletion[] {
  const tables = new Map<string, string>();
  const orders = new Map<string, string>();
  const all: AccountDeletion[] = [];
  for (const [name, list] of modules)
    for (const step of list) {
      const file = fileOf(name);
      checkNames(step, file);
      claim('account deletion table', tables, step.table, file);
      if (step.how === 'deleteWhere')
        claim('account deletion order', orders, String(step.order), file);
      all.push(step);
    }
  return all;
}

/** The columns a step sets to NULL: only a `setNull` step declares any. */
const columnsOf = (step: AccountDeletion): readonly string[] =>
  step.columns ?? [];

/** Throws for a table or column name of `step` that is none. */
function checkNames(step: AccountDeletion, file: string): void {
  const names = [
    step.table,
    ...Object.keys(step.holds ?? {}),
    ...columnsOf(step),
  ];
  for (const one of names)
    if (!NAME.test(one))
      throw new Error(`${file}: "${one}" is not a table or column name.`);
}

/** The steps `removeAccount` runs: the deletions by their order, then the columns set to NULL. */
export function runDeletion(
  db: Db,
  modules: ListedDeletions,
  who: Deleted,
): void {
  const steps = declarationsOf(modules);
  const deletes = steps
    .filter((step): step is DeleteWhere => step.how === 'deleteWhere')
    .sort((one, other) => one.order - other.order);
  for (const step of deletes)
    db.prepare(`DELETE FROM ${step.table} WHERE ${step.where}`).run(who);
  for (const step of steps)
    for (const column of columnsOf(step))
      db.prepare(
        `UPDATE ${step.table} SET ${column} = NULL WHERE ${column} = ?`,
      ).run(who.id);
}
