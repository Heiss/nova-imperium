// Guard (#480, D4): the column `due` of the fleets is the time of the next
// event of a fleet, written by `FleetRepo.save` from `dueAt` (src/core/holding.ts).
// A raw write that changes `arr`, `ret`, `hold` or `state` of a fleet without
// `due`, or inserts a fleet with named columns without it, leaves the fleet
// due at the wrong time: the default 0 makes it due at once. Migrations and
// their upgrade tests are frozen and read the old state; everything else
// (the code, the tests, the seeds of the E2E tests) sets `due` with the rest.
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SELF = 'src/test/fleet-due-writes.test.ts';
const FROZEN = /^src\/server\/db\/(migrations|upgrades)\//;

/** The files of the code, the tests and the seeds that may hold SQL on `fleets`. */
const files = globSync('{src,e2e,scripts}/**/*.ts').filter(
  (file) => file !== SELF && !FROZEN.test(file),
);

/** The SET part of every `UPDATE fleets SET …` of a text, up to its WHERE. */
const updates = (text: string): string[] =>
  [
    ...text.matchAll(
      /UPDATE\s+fleets\s+SET\s+([\s\S]*?)(?:\bWHERE\b|`|"|'|$)/gi,
    ),
  ].map((found) => found[1]!);

/** The column list of every `INSERT INTO fleets (…)` of a text, up to its VALUES. */
const inserts = (text: string): string[] =>
  [...text.matchAll(/INSERT\s+INTO\s+fleets\s*\(([\s\S]*?)\)\s*VALUES/gi)].map(
    (found) => found[1]!,
  );

const TIMES = /\b(arr|ret|hold|state)\s*=/;
const DUE_COLUMN = /\bdue\b/;

/** What a write is called in the message: the file and the start of the SQL. */
const named = (file: string, query: string): string =>
  `${file}: ${query.replace(/\s+/g, ' ').trim().slice(0, 60)}`;

describe('writes of the column due of the fleets (#480, D4)', () => {
  it('finds the files it reads', () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain('src/server/db/repos/fleets.ts');
    expect(files).toContain('e2e/seed/fleets.ts');
  });

  it('sets `due` in every UPDATE of the time or the state of a fleet', () => {
    const missing = files.flatMap((file) =>
      updates(readFileSync(file, 'utf8'))
        .filter((query) => TIMES.test(query) && !DUE_COLUMN.test(query))
        .map((query) => named(file, query)),
    );
    expect(missing).toEqual([]);
  });

  it('sets `due` in every INSERT of a fleet with named columns', () => {
    const missing = files.flatMap((file) =>
      inserts(readFileSync(file, 'utf8'))
        .filter((columns) => !DUE_COLUMN.test(columns))
        .map((columns) => named(file, columns)),
    );
    expect(missing).toEqual([]);
  });

  it('knows the writes it looks for', () => {
    expect(updates("UPDATE fleets SET arr = 1 WHERE id = 'x'")).toEqual([
      'arr = 1 ',
    ]);
    expect(updates('UPDATE fleets SET union_id = ?')).toEqual(['union_id = ?']);
    expect(
      TIMES.test('ret = ?, due = ?') && DUE_COLUMN.test('ret = ?, due = ?'),
    ).toBe(true);
    expect(inserts('INSERT INTO fleets (id, arr) VALUES (1, 2)')).toEqual([
      'id, arr',
    ]);
    expect(inserts("INSERT INTO fleets VALUES ('f1', 2)")).toEqual([]);
  });
});
