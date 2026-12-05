// Runs the deletion of an account over the declarations of the modules (#578):
// the deletions by their order, then the columns set to NULL. The SQL of the
// steps is the modules' own (`where` of a declaration); no table is named here.
import {
  columnsOf,
  declarationsOf,
  type DeleteWhere,
  type Deleted,
  type ListedDeletions,
} from '../account-deletion.ts';
import type { Db } from '../database.ts';
import type { RepositoryModule } from './contract.ts';

/** The steps `removeAccount` runs: the deletions by their order, then the columns set to NULL. */
export function runDeletion(
  database: Db,
  modules: ListedDeletions,
  actor: Deleted,
): void {
  const steps = declarationsOf(modules);
  const deletes = steps
    .filter((step): step is DeleteWhere => step.handling === 'deleteWhere')
    .sort((first, other) => first.order - other.order);
  for (const step of deletes)
    database
      // sql-constant: table and where are text of the deletion declarations of the repositories.
      .prepare(`DELETE FROM ${step.table} WHERE ${step.where}`)
      .run(actor);
  for (const step of steps)
    for (const column of columnsOf(step))
      database
        // sql-constant: table and column are names of the deletion declarations of the repositories.
        .prepare(
          `UPDATE ${step.table} SET ${column} = NULL WHERE ${column} = ?`,
        )
        .run(actor.id);
}

export interface AccountDeletions {
  /** Deletes what the declarations of `modules` say hangs on the account `who`. */
  execute(modules: ListedDeletions, who: Deleted): void;
}

/** The deletion of an account on `Ctx`. */
export const repository = {
  key: 'accountDeletions',
  make: (database: Db): AccountDeletions => ({
    execute: (modules, actor) => runDeletion(database, modules, actor),
  }),
} as const satisfies RepositoryModule;
