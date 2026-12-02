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

export interface AccountDeletions {
  /** Deletes what the declarations of `modules` say hangs on the account `who`. */
  run(modules: ListedDeletions, who: Deleted): void;
}

/** The deletion of an account on `Ctx`. */
export const repository = {
  key: 'accountDeletions',
  make: (db: Db): AccountDeletions => ({
    run: (modules, who) => runDeletion(db, modules, who),
  }),
} as const satisfies RepositoryModule;
