// Upgrade test of migration 20261201T0800-report-participants (#578): the
// reports stored before get their participants once, from the titles and
// fields the deletion of an account matched until then; a report that
// matches none, or already has participants, stays as it is.
import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate, type Db } from '../database.ts';
import migrations from '../migrations/578/migrations.ts';

const UPGRADE_ID = '20261201T0800-report-participants';
const through = migrationsThrough(UPGRADE_ID);

/** A running round: Anna, Bert and Cora, Bert's planet at [1:1:4]; reports to Anna. */
function runningRound(): Db {
  const database = databaseAt(through.length - 1);
  database.exec(`
    INSERT INTO users (id, name, salt, pw_hash, created) VALUES
      ('u_Anna', 'Anna', 's', 'h', 1), ('u_Bert', 'Bert', 's', 'h', 1),
      ('u_Cora', 'Cora', 's', 'h', 1);
    INSERT INTO planets (id, owner, name, g, s, p, temp, res_m, res_c, res_d, t, created, kind) VALUES
      ('p1_1_4', 'u_Bert', 'Heim', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'planet'),
      ('m1_1_4', 'u_Cora', 'Mond', 1, 1, 4, 40, 0, 0, 0, 1, 1, 'moon');
  `);
  const append = database.prepare(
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
    [
      'invitation',
      'info',
      'Einladung zum Verbandsangriff [1:1:4]',
      { text: 'Bert lädt dich zu einem Verbandsangriff auf [1:1:4] ein.' },
    ],
    [
      'hold-launch',
      'info',
      'Wache unterwegs [1:1:4]',
      { text: 'Cora schickt eine Wache zu Heim [1:1:4]. Ankunft: morgen.' },
    ],
    [
      'hold-arrival',
      'info',
      'Wache eingetroffen [1:1:4]',
      {
        text: 'Cora hält mit einer Flotte Wache bei Heim [1:1:4] bis morgen.',
      },
    ],
    [
      'hold-sent-away',
      'info',
      'Wache weggeschickt [1:1:4]',
      {
        text: 'Bert hat deine Wache bei Heim [1:1:4] weggeschickt. Deine Flotte kehrt zurück.',
      },
    ],
    [
      'union-battle',
      'battle',
      'Kampfbericht [1:1:4] – gewonnen',
      {
        attName: 'Anna',
        defName: 'Bert',
        attackers: [{ name: 'Cora' }, { name: 'Niemand' }],
      },
    ],
    [
      'held-battle',
      'battle',
      'Feindkontakt! Heim [1:1:4] wird von Anna angegriffen',
      { attName: 'Anna', defName: 'Bert', held: [{ name: 'Cora' }] },
    ],
    [
      'spy-held',
      'spy',
      'Auspex-Bericht von Heim [1:1:4]',
      { defName: 'Bert', held: [{ name: 'Cora', ships: {} }] },
    ],
    [
      'unknown-hold',
      'info',
      'Wache unterwegs [1:1:4]',
      { text: 'Niemand schickt eine Wache zu Heim [1:1:4].' },
    ],
  ];
  rows.forEach(([id, type, title, body], sequence) =>
    append.run(id, sequence, type, title, JSON.stringify(body)),
  );
  return database;
}

const participants = (database: Db): Record<string, unknown> =>
  Object.fromEntries(
    (
      database.prepare('SELECT id, body FROM reports ORDER BY seq').all() as {
        id: string;
        body: string;
      }[]
    ).map((result) => [
      result.id,
      (JSON.parse(result.body) as { participants?: unknown }).participants ??
        null,
    ]),
  );

describe(`upgrade to migration ${UPGRADE_ID}`, () => {
  it('gives the known reports the recipient and the players they name, and leaves the rest', () => {
    expect(migrations.map((member) => member.id)).toContain(UPGRADE_ID);
    const database = runningRound();
    expect(migrate(database, through)).toBe(1);
    const found = participants(database);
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
      // The kinds of the reports a first version of the backfill missed (review of #590).
      invitation: ['u_Anna', 'u_Bert'],
      'hold-launch': ['u_Anna', 'u_Cora'],
      'hold-arrival': ['u_Anna', 'u_Cora'],
      'hold-sent-away': ['u_Anna', 'u_Bert'],
      'union-battle': expect.arrayContaining(['u_Anna', 'u_Bert', 'u_Cora']),
      'held-battle': expect.arrayContaining(['u_Anna', 'u_Bert', 'u_Cora']),
      'spy-held': expect.arrayContaining(['u_Anna', 'u_Bert', 'u_Cora']),
      'unknown-hold': null,
    });
    for (const id of ['union-battle', 'held-battle', 'spy-held'])
      expect(found[id], id).toHaveLength(3);
    expect(found.battle).toHaveLength(2);
    database.close();
  });

  it('keeps the other fields of a report', () => {
    const database = runningRound();
    migrate(database, through);
    const body = JSON.parse(
      (
        database
          .prepare("SELECT body FROM reports WHERE id = 'spy-new'")
          .get() as {
          body: string;
        }
      ).body,
    ) as Record<string, unknown>;
    expect(body.text).toBe(
      'Eine fremde Flotte von Cora [1:1:9] wurde gesichtet.',
    );
    database.close();
  });
});
