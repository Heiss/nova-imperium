// The missions and the kinds of a report against the CHECKs of the database
// (#582; owner, 2026-12-01, like chat-events-check.test.ts): the missions
// are generated from the folders of src/features/missions and the kinds of
// a report are listed in src/core/report-types.ts, while the CHECKs of
// `fleets.mission` and `reports.type` are written by migrations, which are
// append-only. A value added to one but not to the other fails here.
import { describe, expect, it } from 'vitest';
import { MISSION } from '../../core/missions.ts';
import { REPORT_TYPES } from '../../core/report-types.ts';
import { openDatabase } from './database.ts';

/**
 * The values of the CHECK on the column `column` itself (`column TEXT …
 * CHECK (column IN (…))`), not those of another CHECK that names it.
 */
function checkedValues(create: string, column: string): string[] {
  const list = new RegExp(
    `\\b${column}\\s+TEXT\\b[^,]*?CHECK\\s*\\(\\s*${column}\\s+IN\\s*\\(([^)]*)\\)`,
    'i',
  ).exec(create)?.[1];
  if (list === undefined) throw new Error(`no CHECK on the column ${column}`);
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]!);
}

/** The statement that created `table` in a migrated database. */
function createOf(table: string): string {
  const db = openDatabase(':memory:');
  try {
    return db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
      )
      .pluck()
      .get(table) as string;
  } finally {
    db.close();
  }
}

describe('the missions and the kinds of a report against the CHECKs of the database (#582)', () => {
  it('reads the CHECK of the column, not another one that names it', () => {
    expect(
      checkedValues(
        "CREATE TABLE t (id TEXT,\n mission TEXT NOT NULL CHECK (mission IN ('a',\n 'b')), x TEXT CHECK (mission IN ('c')))",
        'mission',
      ),
    ).toEqual(['a', 'b']);
    expect(() => checkedValues('CREATE TABLE t (x TEXT)', 'type')).toThrow(
      'no CHECK on the column type',
    );
  });

  it('allows in fleets.mission exactly the missions of the generated index', () => {
    const checked = checkedValues(createOf('fleets'), 'mission');
    const missions = Object.keys(MISSION);
    expect(
      [...checked].sort(),
      `The CHECK of fleets.mission (${checked.join(', ')}) and the missions (${missions.join(', ')}) differ: a new or removed mission needs a migration that rewrites the CHECK (migrations are append-only).`,
    ).toEqual([...missions].sort());
  });

  it('allows in reports.type exactly the kinds of src/core/report-types.ts', () => {
    const checked = checkedValues(createOf('reports'), 'type');
    expect(
      [...checked].sort(),
      `The CHECK of reports.type (${checked.join(', ')}) and REPORT_TYPES (${REPORT_TYPES.join(', ')}) differ: a new or removed kind needs a migration that rewrites the CHECK.`,
    ).toEqual([...REPORT_TYPES].sort());
  });
});
