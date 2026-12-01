// Upgrade test of migration 20261201T0800-report-participants (#578): the
// reports stored before get their participants once, from the titles and
// fields the deletion of an account matched until then; a report that
// matches none, or already has participants, stays as it is.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/578/migrations.ts';

const ID = '20261201T0800-report-participants';
const through = migrationsThrough(ID);

/** A running round: Anna, Bert and Cora, Bert's planet at [1:1:4]; reports to Anna. */
function runningRound(): Db {
  const db = databaseAt(through.length - 1);
  db.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1), ('u_Bert', 'Bert', 's', 'h', 1),
      ('u_Cora', 'Cora', 's', 'h', 1);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_4', 'u_Bert', 'Heim', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'planet'),
      ('m1_1_4', 'u_Cora', 'Mond', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'moon');
  `);
  const add = db.prepare(
    "INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES (?, 'u_Anna', 1, ?, ?, ?, ?)",
  );
  const rows: [string, string, string, object][] = [
    [
      'battle',
      'battle',
      'Kampfbericht [1:1:4]',
      { attName: 'Anna', defName: 'Bert' },
    ],
    ['delivery', 'info', 'Lieferung von Bert', { text: 'x' }],
    [
      'spy-new',
      'info',
      'Auspex-Aktivität',
      { text: 'Eine fremde Flotte von Cora [1:1:9] wurde gesichtet.' },
    ],
    [
      'spy-old',
      'info',
      'Spionageaktivität',
      { text: 'Eine fremde Flotte von Bert [1:1:9] wurde gesichtet.' },
    ],
    [
      'missile',
      'info',
      'Feindkontakt! Heim [1:1:9] wird von Cora angegriffen',
      { text: 'x' },
    ],
    ['transport', 'info', 'Transport erreicht [1:1:4]', { text: 'x' }],
    ['unknown', 'info', 'Lieferung von Niemand', { text: 'x' }],
    [
      'plain',
      'info',
      'Rückkehr zu Heim [1:1:9]',
      { text: 'Deine Flotte ist zurück.' },
    ],
    [
      'done',
      'info',
      'Lieferung von Bert',
      { text: 'x', participants: ['u_Cora'] },
    ],
  ];
  rows.forEach(([id, type, title, body], seq) =>
    add.run(id, seq, type, title, JSON.stringify(body)),
  );
  return db;
}

const participants = (db: Db): Record<string, unknown> =>
  Object.fromEntries(
    (
      db.prepare('SELECT id, body FROM reports ORDER BY seq').all() as {
        id: string;
        body: string;
      }[]
    ).map((r) => [
      r.id,
      (JSON.parse(r.body) as { participants?: unknown }).participants ?? null,
    ]),
  );

describe(`upgrade to migration ${ID}`, () => {
  it('gives the known reports the recipient and the players they name, and leaves the rest', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const db = runningRound();
    expect(migrate(db, through)).toBe(1);
    const found = participants(db);
    expect(found).toEqual({
      battle: expect.arrayContaining(['u_Anna', 'u_Bert']),
      delivery: ['u_Anna', 'u_Bert'],
      'spy-new': ['u_Anna', 'u_Cora'],
      'spy-old': ['u_Anna', 'u_Bert'],
      missile: ['u_Anna', 'u_Cora'],
      // The planet at the coordinates, not its moon.
      transport: ['u_Anna', 'u_Bert'],
      unknown: null,
      plain: null,
      done: ['u_Cora'],
    });
    expect(found.battle).toHaveLength(2);
    db.close();
  });

  it('keeps the other fields of a report', () => {
    const db = runningRound();
    migrate(db, through);
    const body = JSON.parse(
      (
        db.prepare("SELECT body FROM reports WHERE id = 'spy-new'").get() as {
          body: string;
        }
      ).body,
    ) as Record<string, unknown>;
    expect(body.text).toBe(
      'Eine fremde Flotte von Cora [1:1:9] wurde gesichtet.',
    );
    db.close();
  });
});
