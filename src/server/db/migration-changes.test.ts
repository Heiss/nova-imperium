// The declared changes of the migrations (#653, layer 1; owner, 2026-12-02):
// a migration declares what it does on purpose to the data that exist before
// it, and on generated data of the version before it nothing else may differ.
// The migrations from before the rule are frozen and stand in
// migration-changes.txt, a list that only shrinks.
import { readFileSync } from 'node:fs';
import fastCheck from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DECLARED, FILE } from '../../../scripts/migration-changes.ts';
import { parseCounts } from '../../../scripts/ratchet.ts';
import { dumpOf, unexplained } from '../../test/migration-changes.ts';
import { plansBefore, upgradeWith } from '../../test/migrations.ts';
import { MIGRATIONS } from './schema.ts';

// As the property test of the migrations: a fixed seed in a pull request, the
// nightly run sets MIGRATION_SEED=random and more runs.
const RUNS = Number(process.env.MIGRATION_RUNS ?? 100);
const SEED =
  process.env.MIGRATION_SEED === 'random'
    ? undefined
    : Number(process.env.MIGRATION_SEED ?? 20261110);
const TIMEOUT = Math.max(10_000, RUNS * 50);

describe('the declared changes of the migrations (#653)', () => {
  it('lists a migration without `changes` on the ratchet file, and only such a migration', async () => {
    const listed = [...parseCounts(readFileSync(FILE, 'utf8'), FILE).keys()];
    const without = [...(await DECLARED.find('.')).keys()];
    expect(without.toSorted()).toEqual(listed.toSorted());
  });

  it('reads the declarations of a migration of an issue file and none from a legacy one', () => {
    const legacy = MIGRATIONS.filter(
      (migration) => migration.number !== undefined,
    );
    expect(legacy).toHaveLength(20);
    expect(legacy.every((migration) => migration.changes === undefined)).toBe(
      true,
    );
  });

  for (const [index, migration] of MIGRATIONS.entries())
    if (migration.changes !== undefined)
      it(
        `${migration.id} changes nothing that it does not declare`,
        { timeout: TIMEOUT },
        () => {
          const place = index + 1;
          fastCheck.assert(
            fastCheck.property(plansBefore(place, MIGRATIONS), (plan) => {
              const result = upgradeWith(place, plan, MIGRATIONS, dumpOf);
              expect(
                unexplained(result.before, result.after, migration.changes!),
              ).toEqual([]);
            }),
            { numRuns: RUNS, seed: SEED },
          );
        },
      );
});
