// The backfill that the test helper runs for every report a test writes
// (#578, #684; owner, 2026-12-03) gives each kind of report the participants
// the real migration gives it: the migration of #578 runs on a small database
// of its own there (`backfilledParticipants`), the real one on a database of
// the version before it, with the same players, places and reports.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../test/migrations.ts';
import { migrate } from './db/database.ts';
import type { Report } from './db/repos/reports.ts';
import {
  addPlanet,
  addUser,
  backfilledParticipants,
  testCtx,
} from './test-helpers.ts';

const MIGRATION = '20261201T0800-report-participants';
const through = migrationsThrough(MIGRATION);
const SPOT = [1, 1, 4];
const OTHER = [1, 2, 2];

type Kind = [id: string, type: Report['type'], title: string, body: object];

/** One report of every kind the migration knows, and the ones it leaves alone. */
const KINDS: Kind[] = [
  [
    'fight',
    'battle',
    'Kampfbericht [1:1:4]',
    { attName: 'Dora', defName: 'Bert' },
  ],
  [
    'fight-union',
    'battle',
    'Kampfbericht [1:2:2] – verloren',
    {
      attName: 'Anna',
      defName: 'Dora',
      attackers: [{ name: 'Cora' }, { name: 'Nobody' }],
      held: [{ name: 'Bert' }],
    },
  ],
  [
    'fight-nobody',
    'battle',
    'Kampfbericht [1:1:4]',
    { attName: 'Nobody', defName: 'Nobody' },
  ],
  ['delivery', 'info', 'Lieferung von Dora', { text: 'Waren sind da.' }],
  [
    'delivery-nobody',
    'info',
    'Lieferung von Nobody',
    { text: 'Waren sind da.' },
  ],
  [
    'watch-new',
    'info',
    'Auspex-Aktivität',
    { text: 'Eine fremde Flotte von Bert [1:2:2] wurde gesichtet.' },
  ],
  [
    'watch-old',
    'info',
    'Spionageaktivität',
    { text: 'Eine fremde Flotte von Cora [1:1:4] wurde gesichtet.' },
  ],
  [
    'watch-nobody',
    'info',
    'Spionageaktivität',
    { text: 'Eine fremde Flotte von Nobody [1:1:4] wurde gesichtet.' },
  ],
  [
    'missile',
    'info',
    'Feindkontakt! Feste [1:2:2] wird von Bert angegriffen',
    { text: 'x' },
  ],
  [
    'arrival-planet',
    'info',
    'Transport erreicht [1:1:4]',
    { text: 'Angekommen.' },
  ],
  [
    'arrival-other',
    'info',
    'Transport erreicht [1:2:2]',
    { text: 'Angekommen.' },
  ],
  [
    'arrival-nowhere',
    'info',
    'Transport erreicht [9:9:9]',
    { text: 'Angekommen.' },
  ],
  [
    'invitation',
    'info',
    'Einladung zum Verbandsangriff [1:2:2]',
    { text: 'Cora lädt dich zu einem Verbandsangriff auf [1:2:2] ein.' },
  ],
  [
    'guard-on-the-way',
    'info',
    'Wache unterwegs [1:1:4]',
    { text: 'Dora schickt eine Wache zu Feste [1:1:4]. Ankunft: bald.' },
  ],
  [
    'guard-there',
    'info',
    'Wache eingetroffen [1:2:2]',
    { text: 'Bert hält mit einer Flotte Wache bei Feste [1:2:2] bis morgen.' },
  ],
  [
    'guard-away',
    'info',
    'Wache weggeschickt [1:1:4]',
    { text: 'Cora hat deine Wache bei Feste [1:1:4] weggeschickt.' },
  ],
  [
    'plain',
    'info',
    'Rückkehr zu Feste [1:1:4]',
    { text: 'Bert, deine Flotte ist zurück.' },
  ],
  [
    'spy',
    'spy',
    'Auspex-Bericht von Feste [1:2:2]',
    { defName: 'Bert', held: [{ name: 'Dora' }] },
  ],
];

/** What the migration gives every report, run on a database of the version before it. */
function real(): Record<string, string[]> {
  const database = databaseAt(through.length - 1);
  database.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1), ('u_Bert', 'Bert', 's', 'h', 1),
      ('u_Cora', 'Cora', 's', 'h', 1), ('u_Dora', 'Dora', 's', 'h', 1);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_4', 'u_Bert', 'Feste', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'planet'),
      ('m1_1_4', 'u_Cora', 'Mond', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'moon'),
      ('p1_2_2', 'u_Dora', 'Feste', 1, 2, 2, 40, 0, 0, 0, 1, 1, 'planet');
  `);
  const insert = database.prepare(
    "INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES (?, 'u_Anna', 1, ?, ?, ?, ?)",
  );
  KINDS.forEach(([id, type, title, body], order) =>
    insert.run(id, order, type, title, JSON.stringify(body)),
  );
  migrate(database, through);
  const found = database.prepare('SELECT id, body FROM reports').all() as {
    id: string;
    body: string;
  }[];
  return Object.fromEntries(
    found.map((entry) => [
      entry.id,
      (JSON.parse(entry.body) as { participants?: string[] }).participants ??
        [],
    ]),
  );
}

/** The same world in a database of today's version, for the helper. */
function today() {
  const context = testCtx();
  for (const name of ['Anna', 'Bert', 'Cora', 'Dora']) addUser(context, name);
  const place = (owner: string, spot: number[], more: object = {}) =>
    addPlanet(context, owner, {
      ...Object.fromEntries(
        ['g', 's', 'p'].map((field, order) => [field, spot[order]]),
      ),
      ...more,
    });
  place('u_Bert', SPOT);
  place('u_Cora', SPOT, { kind: 'moon', id: 'm1_1_4' });
  place('u_Dora', OTHER);
  return context;
}

describe('the backfill of the test helper against the migration of #578 (#684)', () => {
  const expected = real();
  const context = today();

  it.each(KINDS.map((kind) => [kind[0], kind] as const))(
    'gives a report of the kind %s the participants the migration gives it',
    (_name, [id, type, title, body]) => {
      const report = { id, time: 1, type, title, ...body } as Report;
      const given = backfilledParticipants(context.db, 'u_Anna', report);
      expect([...given].sort()).toEqual([...expected[id]!].sort());
    },
  );

  it('has a case for every kind the migration knows and one it leaves alone', () => {
    const lists = Object.values(expected);
    expect(lists.filter((list) => list.length > 0).length).toBeGreaterThan(12);
    expect(expected['plain']).toEqual([]);
    expect(expected['arrival-nowhere']).toEqual([]);
    // The recipient is a participant of every report the migration changes.
    for (const list of lists.filter((entry) => entry.length > 0))
      expect(list).toContain('u_Anna');
  });

  it('gives the recipient and the one player the report names, no other', () => {
    const report = {
      id: 'solo',
      time: 1,
      type: 'info',
      title: 'Lieferung von Cora',
      text: 'x',
    } as Report;
    expect(backfilledParticipants(context.db, 'u_Anna', report).sort()).toEqual(
      ['u_Anna', 'u_Cora'],
    );
  });
});
