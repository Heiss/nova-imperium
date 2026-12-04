// The ratchet of the migrations without declared changes (#653, layer 1;
// owner, 2026-12-02): each migration declares what it does on purpose to the
// data that exist before it (`changes`, src/server/db/migration-files.ts), and
// its upgrade test fails on any other difference. The migrations on main
// before this rule are frozen and cannot get the field; their IDs stand in
// migration-changes.txt, a list that may only shrink (scripts/ratchet.ts), so
// a new migration without `changes` is a finding that fails the check.
//
//   node scripts/migration-changes.ts [<base>]   checks against the base (the
//        CI passes HEAD^1; locally the merge base with origin/main)
//   node scripts/migration-changes.ts --write    lowers migration-changes.txt
import { MIGRATIONS } from '../src/server/db/schema.ts';
import { type Counts, type Ratchet, ratchetCli } from './ratchet.ts';

/** The ratchet file. */
export const FILE = 'migration-changes.txt';

/** The ratchet of the migrations that declare no changes. */
export const DECLARED: Ratchet = {
  file: FILE,
  what: 'migrations without declared changes',
  header: [
    'The migrations that declare no `changes` (#653): the ones from before the rule, which are frozen. A new migration declares its changes.',
    'The list may only shrink; only the owner adds a line. Lower it with: node scripts/migration-changes.ts --write',
  ],
  bare: true,
  find: (): Counts =>
    new Map(
      MIGRATIONS.filter((migration) => migration.changes === undefined).map(
        (migration) => [migration.id, 1],
      ),
    ),
};

if (import.meta.main) await ratchetCli(DECLARED);
