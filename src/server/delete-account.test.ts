import { describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../core/types.ts';
import {
  adminDeleteAccount,
  deleteAccount,
  forgetDeletedNames,
} from './delete-account.ts';
import { announce } from './game/admin.ts';
import { GameError } from './game/context.ts';
import { addPlanet, addUser, testCtx } from './test-helpers.ts';

// The password check is the cost of every login here; the result of the same
// password and salt is computed once (src/test/scrypt-memo.ts).
vi.mock('node:crypto', async (original) =>
  (await import('../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

function setup() {
  const ctx = testCtx();
  const gone = addUser(ctx, 'Gone');
  const stay = addUser(ctx, 'Stay');
  const home = addPlanet(ctx, gone.id, { p: 4 });
  const other = addPlanet(ctx, stay.id, { p: 9 });
  return { ctx, gone, stay, home, other };
}

const transport = (id: string, at: string, participants: string[]) => ({
  id,
  time: 1,
  type: 'info' as const,
  title: `Transport erreicht ${at}`,
  text: `Deine Flotte erreicht ${at} und liefert 10 Metall.`,
  participants,
});

function fleet(over: Partial<Fleet>): Fleet {
  return {
    id: 'f',
    owner: 'u_Stay',
    from: 'p1_1_9',
    fromC: { g: 1, s: 1, p: 9 },
    to: 'p1_1_4',
    toC: { g: 1, s: 1, p: 4 },
    mission: 'transport',
    ships: { kt: 1 },
    cargo: { m: 0, c: 0, d: 0 },
    dep: 1_000_000 - 100,
    arr: 1_000_000 + 500,
    ret: 1_000_000 + 1100,
    state: 'out',
    recalled: false,
    fuel: 0,
    ...over,
  };
}

describe('deleteAccount', () => {
  it('refuses a wrong or missing password and keeps the account', () => {
    const { ctx, gone } = setup();
    for (const password of ['wrong', undefined, 7]) {
      expect(() => deleteAccount(ctx, gone, password)).toThrow(
        new GameError('Das bisherige Passwort ist falsch.'),
      );
    }
    expect(ctx.players.get(gone.id)).not.toBeNull();
  });

  it('removes the reports that name it by their participants, with their push jobs (#578)', () => {
    const { ctx, gone, stay, home, other } = setup();
    ctx.reports.add(
      stay.id,
      transport('to-gone', '[1:1:4]', [stay.id, gone.id]),
      10,
    );
    ctx.reports.add(stay.id, transport('to-stay', '[1:1:9]', [stay.id]), 10);
    const db = ctx.db;
    db.prepare("INSERT INTO push_subscriptions VALUES ('e', ?, 'k', 'a')").run(
      stay.id,
    );
    const job = db.prepare(
      "INSERT INTO push_jobs (endpoint, kind, event_key, due, retry_at) VALUES ('e', ?, ?, 0, 0)",
    );
    job.run('messages', 'to-gone');
    job.run('messages', 'to-stay');
    job.run('fleets', 'to-gone');
    expect(home.p).toBe(4);
    expect(other.p).toBe(9);

    deleteAccount(ctx, gone, 'secret1');

    expect(ctx.reports.ofPlayer(stay.id).map((r) => r.id)).toEqual(['to-stay']);
    expect(
      db.prepare('SELECT kind, event_key FROM push_jobs ORDER BY kind').all(),
    ).toEqual([
      { kind: 'fleets', event_key: 'to-gone' },
      { kind: 'messages', event_key: 'to-stay' },
    ]);
  });

  it('finds reports only by their participants, never by a title or a name (owner, 2026-12-01, #578)', () => {
    const { ctx, gone, stay } = setup();
    const report = (id: string, title: string, participants: string[]) => ({
      id,
      time: 1,
      type: 'info' as const,
      title,
      // Only a report of the title the backfill knows may name the player:
      // the test helpers ask the backfill of #578 for every player a report
      // names, and this „Kampfbericht“ is no kind it could find.
      text:
        participants.includes(gone.id) && title === 'Auspex-Aktivität'
          ? 'Eine fremde Flotte von Gone [1:1:4] wurde gesichtet.'
          : 'Eine fremde Flotte wurde gesichtet.',
      participants,
    });
    ctx.reports.add(
      stay.id,
      report('named', 'Auspex-Aktivität', [gone.id]),
      10,
    );
    ctx.reports.add(
      stay.id,
      report('both', 'Kampfbericht', [stay.id, gone.id]),
      10,
    );
    // A report stored before #578 without participants is found by nothing
    // (the migration gives the known ones theirs); written past the guard of
    // the tests, which refuses such a report.
    ctx.db
      .prepare(
        "INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES ('title-only', ?, 1, 98, 'info', 'Lieferung von Gone', '{\"text\":\"Gone\"}')",
      )
      .run(stay.id);
    ctx.reports.add(
      stay.id,
      report('other', 'Auspex-Aktivität', [stay.id]),
      10,
    );
    deleteAccount(ctx, gone, 'secret1');

    expect(
      ctx.reports
        .ofPlayer(stay.id)
        .map((r) => r.id)
        .sort(),
    ).toEqual(['other', 'title-only']);
  });

  it('writes „Gelöschter Spieler“ for its name in the server messages and their waiting pushes (#590)', () => {
    const { ctx, gone, stay } = setup();
    const third = addUser(ctx, 'Goner');
    const db = ctx.db;
    db.prepare("INSERT INTO push_subscriptions VALUES ('e', ?, 'k', 'a')").run(
      stay.id,
    );
    announce(ctx, 'Glückwunsch an Gone und Gonerich, nicht an gone.');
    announce(ctx, 'Gonerich gewinnt.');
    // Another report of the same words that is no server message stays;
    // written past the guard of the tests, which refuses it.
    db.prepare(
      "INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES ('own', ?, 1, 97, 'info', 'Notiz', '{\"text\":\"Gone\"}')",
    ).run(stay.id);
    const texts = (id: string) =>
      ctx.reports
        .ofPlayer(id)
        .map((r) => `${r.title}: ${(r as { text?: string }).text}`)
        .sort();

    deleteAccount(ctx, gone, 'secret1');

    const after = [
      'Notiz: Gone',
      'Servernachricht: Glückwunsch an Gelöschter Spieler und Gonerich, nicht an Gelöschter Spieler.',
      'Servernachricht: Gonerich gewinnt.',
    ];
    expect(texts(stay.id)).toEqual(after);
    expect(texts(third.id)).toEqual(after.slice(1));
    expect(
      db.prepare('SELECT body FROM push_jobs ORDER BY body').pluck().all(),
    ).toEqual([after[1], after[2]]);
  });

  it('finds a name with a quote or a backslash in a server message too (#590)', () => {
    const ctx = testCtx();
    const gone = addUser(ctx, 'Ö"\\x');
    const stay = addUser(ctx, 'Stay');
    announce(ctx, 'Tschüss Ö"\\x.');
    deleteAccount(ctx, gone, 'secret1');
    expect(ctx.reports.ofPlayer(stay.id)).toMatchObject([
      { text: 'Tschüss Gelöschter Spieler.' },
    ]);
  });

  it('sends fleets on their way to its planets home', () => {
    const { ctx, gone } = setup();
    const now = ctx.now();
    ctx.fleets.save(fleet({ id: 'out' }));
    ctx.fleets.save(
      fleet({ id: 'late', dep: now - 900, arr: now - 100, ret: now + 9000 }),
    );
    ctx.fleets.save(
      fleet({ id: 'back', state: 'back', ret: now + 700, recalled: false }),
    );
    ctx.fleets.save(
      fleet({ id: 'elsewhere', to: 'p1_1_9', toC: { g: 1, s: 1, p: 9 } }),
    );
    // A fleet that holds there (#55) is home after the time of its flight,
    // by the rule of the core (#578, turnHomeAt): no recall mark.
    ctx.fleets.save(
      fleet({
        id: 'hold',
        mission: 'hold',
        state: 'hold',
        dep: now - 900,
        arr: now - 300,
        ret: now + 9000,
        hold: 9000,
      }),
    );

    deleteAccount(ctx, gone, 'secret1');

    expect(ctx.fleets.get('hold')).toMatchObject({
      state: 'back',
      recalled: false,
      ret: now + 600,
      to: 'p1_1_9',
    });

    const out = ctx.fleets.get('out')!;
    expect(out).toMatchObject({
      state: 'back',
      recalled: true,
      ret: now + 100,
      to: 'p1_1_9',
      toC: { g: 1, s: 1, p: 9 },
    });
    // One that arrived but was not yet handled flies home from its arrival
    // (#578, the core's homeAt).
    expect(ctx.fleets.get('late')).toMatchObject({
      state: 'back',
      ret: now + 700,
    });
    expect(ctx.fleets.get('back')).toMatchObject({
      state: 'back',
      recalled: false,
      ret: now + 700,
      to: 'p1_1_9',
    });
    expect(ctx.fleets.get('elsewhere')).toMatchObject({
      state: 'out',
      ret: now + 1100,
    });
  });

  it('removes its invitations, audit entries and passkey challenges', () => {
    const { ctx, gone, stay } = setup();
    const db = ctx.db;
    const count = (sql: string) =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get() as { n: number }).n;
    db.prepare(
      'INSERT INTO invitations (id, email, token_hash, created_by, created, expires) VALUES (?, ?, ?, NULL, 0, 9)',
    ).run('i1', gone.email, 'h1');
    db.prepare(
      'INSERT INTO invitations (id, email, token_hash, created_by, created, expires) VALUES (?, ?, ?, NULL, 0, 9)',
    ).run('i2', stay.email, 'h2');
    const audit = db.prepare(
      "INSERT INTO audit_events (time, actor, category, action, outcome, target, detail) VALUES (0, ?, 'c', 'a', 'ok', ?, '{}')",
    );
    audit.run(gone.id, stay.id);
    audit.run(stay.id, gone.id);
    audit.run(stay.id, stay.id);
    const session = db.prepare('INSERT INTO sessions VALUES (?, ?, 9e9)');
    session.run('s-gone', gone.id);
    session.run('s-stay', stay.id);
    const challenge = db.prepare(
      "INSERT INTO passkey_challenges VALUES (?, 'c', ?, 9e9)",
    );
    challenge.run('c-gone', 's-gone');
    challenge.run('c-stay', 's-stay');
    challenge.run('c-login', null);

    deleteAccount(ctx, gone, 'secret1');

    expect(count('invitations')).toBe(1);
    expect(count('audit_events')).toBe(1);
    expect(
      db.prepare('SELECT id FROM passkey_challenges ORDER BY id').all(),
    ).toEqual([{ id: 'c-login' }, { id: 'c-stay' }]);
    expect(ctx.players.get(gone.id)).toBeNull();
    expect(ctx.players.get(stay.id)).not.toBeNull();
  });
});

/** A world with something of the account in many tables, and an admin. */
function richWorld() {
  const w = setup();
  const boss = addUser(w.ctx, 'Boss', { admin: true });
  const db = w.ctx.db;
  w.ctx.reports.add(
    w.stay.id,
    transport('to-gone', '[1:1:4]', [w.stay.id, w.gone.id]),
    10,
  );
  w.ctx.fleets.save(fleet({}));
  db.prepare(
    "INSERT INTO guilds (id, tag, name, description, founder) VALUES ('g1', 'GG', 'Gilde', '', ?)",
  ).run(w.gone.id);
  db.prepare("INSERT INTO friendships VALUES (?, ?, 'friend')").run(
    w.gone.id,
    w.stay.id,
  );
  db.prepare(
    "INSERT INTO private_messages (sender, recipient, time, text) VALUES (?, ?, 1, 'Hallo')",
  ).run(w.gone.id, w.stay.id);
  db.prepare(
    'INSERT INTO invitations (id, email, token_hash, created_by, created, expires) VALUES (?, ?, ?, NULL, 0, 9)',
  ).run('i1', w.gone.email, 'h1');
  db.prepare(
    "INSERT INTO audit_events (time, actor, category, action, outcome, target, detail) VALUES (0, ?, 'c', 'a', 'ok', ?, '{}')",
  ).run(boss.id, w.gone.id);
  db.prepare("INSERT INTO sessions VALUES ('s-gone', ?, 9e9)").run(w.gone.id);
  return { ...w, boss };
}

/** Every row of every table, in a fixed order. */
function dump(ctx: ReturnType<typeof testCtx>): Record<string, unknown[]> {
  const tables = ctx.db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .pluck()
    .all() as string[];
  return Object.fromEntries(
    tables.map((t) => [
      t,
      ctx.db
        .prepare(`SELECT * FROM "${t}"`)
        .all()
        .map((r) => JSON.stringify(r))
        .sort(),
    ]),
  );
}

describe('the deletion by the admin (#541)', () => {
  const ask = (over: Record<string, unknown> = {}) => ({
    player: 'u_Gone',
    reason: 'Zweitkonto',
    name: 'Gone',
    ...over,
  });

  it('leaves the same database as the own deletion of the same account', () => {
    const own = richWorld();
    const byAdmin = richWorld();
    deleteAccount(own.ctx, own.gone, 'secret1');
    const done = adminDeleteAccount(byAdmin.ctx, byAdmin.boss, ask());
    expect(done.user.id).toBe('u_Gone');
    expect(done.reason).toBe('Zweitkonto');
    expect(dump(byAdmin.ctx)).toEqual(dump(own.ctx));
    expect(byAdmin.ctx.players.get('u_Gone')).toBeNull();
    expect(
      byAdmin.ctx.db.prepare('SELECT COUNT(*) FROM guilds').pluck().get(),
    ).toBe(0);
  });

  it('takes the reason and the typed name cleaned of spaces, the reason cut at 200', () => {
    const { ctx, boss } = richWorld();
    const done = adminDeleteAccount(
      ctx,
      boss,
      ask({ name: '  Gone ', reason: ` ${'x'.repeat(250)} ` }),
    );
    expect(done.reason).toBe('x'.repeat(200));
    expect(ctx.players.get('u_Gone')).toBeNull();
  });

  it('refuses an unknown player, the own and an admin account, no reason and a wrong name', () => {
    const { ctx, boss } = richWorld();
    const other = addUser(ctx, 'Chef', { admin: true });
    const cases: [Record<string, unknown>, string][] = [
      [ask({ player: 'u_Nobody' }), 'Spieler nicht gefunden.'],
      [ask({ player: undefined }), 'Spieler nicht gefunden.'],
      [
        ask({ player: boss.id, name: 'Boss' }),
        'Dieses Konto kann nur auf dem Server verwaltet werden.',
      ],
      [
        ask({ player: other.id, name: 'Chef' }),
        'Dieses Konto kann nur auf dem Server verwaltet werden.',
      ],
      [ask({ reason: '   ' }), 'Bitte einen Grund angeben.'],
      [ask({ reason: undefined }), 'Bitte einen Grund angeben.'],
      [
        ask({ name: 'gone' }),
        'Der eingegebene Name stimmt nicht mit dem Spieler überein.',
      ],
      [
        ask({ name: undefined }),
        'Der eingegebene Name stimmt nicht mit dem Spieler überein.',
      ],
    ];
    const before = dump(ctx);
    // The own account, even with a record that lost the admin flag.
    const self = ctx.players.get('u_Gone')!;
    expect(() => adminDeleteAccount(ctx, self, ask())).toThrow(
      new GameError('Dieses Konto kann nur auf dem Server verwaltet werden.'),
    );
    for (const [body, message] of cases)
      expect(() => adminDeleteAccount(ctx, boss, body)).toThrow(
        new GameError(message),
      );
    expect(dump(ctx)).toEqual(before);
  });
});

describe('the names of deleted accounts in the audit log (#541)', () => {
  it('leave it at the end of the round; the rest of the entry stays', () => {
    const ctx = testCtx();
    const add = ctx.db.prepare(
      "INSERT INTO audit_events (time, actor, category, action, outcome, target, detail) VALUES (1, 'u_Boss', 'admin.write', ?, 'ok', 'u_Gone', ?)",
    );
    add.run('deleteAccount', JSON.stringify({ reason: 'R', name: 'Gone' }));
    add.run('deleteAccount', JSON.stringify({ reason: 'R2' }));
    add.run('ban', JSON.stringify({ reason: 'R3', name: 'Kept' }));
    forgetDeletedNames(ctx);
    expect(
      ctx.db
        .prepare('SELECT action, detail FROM audit_events ORDER BY id')
        .all(),
    ).toEqual([
      { action: 'deleteAccount', detail: '{"reason":"R"}' },
      { action: 'deleteAccount', detail: '{"reason":"R2"}' },
      { action: 'ban', detail: '{"reason":"R3","name":"Kept"}' },
    ]);
  });
});
