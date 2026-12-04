---
type: log-entry
date: 2026-12-03T17:00
kind: Code
issues: [653]
---

#653, layer 1 (owner, 2026-12-02): a migration declares what it does on purpose to the data that exist before it (`changes`, the type `Change` of `migration-files.ts`), and the comparison of `src/test/migration-changes.ts` fails on any other difference between the data before and after on generated data: a lost row, a changed value, a column or a table that goes. The migrations on main before the rule are frozen and cannot get the field; their 56 IDs stand in `migration-changes.txt`, a ratchet that only shrinks (`pnpm lint:declared`, in the CI against `HEAD^1`), so a new migration without `changes` fails. `pnpm new-migration` writes `changes: []`. The comparison takes the declarations as a list, so another source for them replaces only the field of the migration. Run on all 56 existing migrations with an empty list it finds no difference on the generated data. Layers 2 and 3 (the state of every demo player before and after, the interface clicked through) are not part of this change. The unit tests add about 1 s to the test run and no step of its own to the CI beyond the ratchet check, which takes under 2 s.
