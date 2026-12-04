// The operator commands on accounts and the exports (#594, owner, 2026-12-01),
// the part of `nova` that needs the game: `user show|suspend|unsuspend|
// logout-all`, `password-link`, `errors export` and `audit export`. Each one
// is audited as `source: operator`; no secret (token, code) is in an entry.
import {
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCommand } from './commands.ts';
import { createVault } from './data-key.ts';
import { moderate } from './game/moderation.ts';
import { addUser, testConfig, testCtx } from './test-helpers.ts';
import { VAPID_PLACE, vapidKeys } from './web-push.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nova-accounts-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setup() {
  const ctx = testCtx(Date.UTC(2026, 11, 2, 3, 4, 5));
  addUser(ctx, 'Anna');
  addUser(ctx, 'Boss', { admin: true });
  const out: string[] = [];
  const err: string[] = [];
  const exec = (...args: string[]) =>
    runCommand(
      ctx,
      testConfig({ dataDir: dir, publicUrl: 'https://game.example.org' }),
      null,
      args,
      {
        out: (l) => out.push(l),
        err: (l) => err.push(l),
      },
    );
  const audit = () =>
    (
      ctx.db
        .prepare(
          'SELECT category, action, outcome, target, detail FROM audit_events ORDER BY id',
        )
        .all() as {
        category: string;
        action: string;
        outcome: string;
        target: string | null;
        detail: string;
      }[]
    ).map((e) => ({
      ...e,
      detail: JSON.parse(e.detail) as Record<string, unknown>,
    }));
  return { ctx, out, err, exec, audit };
}

/** The permission bits and the content of a file, from one open descriptor (no gap between the look and the read). */
function mine(file: string): { mode: number; bytes: Buffer } {
  const fd = openSync(file, 'r');
  try {
    return { mode: fstatSync(fd).mode & 0o777, bytes: readFileSync(fd) };
  } finally {
    closeSync(fd);
  }
}

describe('`nova user show <name>`', () => {
  it('prints the record of the account and audits the read', async () => {
    const s = setup();
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s1', 'u_Anna');
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s2', 'u_Anna');
    expect(await s.exec('user', 'show', 'anna')).toBe(0);
    expect(s.out).toEqual([
      'id: u_Anna',
      'name: Anna',
      'email: anna@example.org',
      'admin: no',
      'created: 2026-12-02T03:04:05.000Z',
      'suspended: no',
      'sessions: 2',
      'authenticator: no',
      'passkeys: 0',
    ]);
    expect(s.audit()).toEqual([
      {
        category: 'admin.read',
        action: 'userShow',
        outcome: 'ok',
        target: 'u_Anna',
        detail: { source: 'operator' },
      },
    ]);
  });

  it('shows a suspension with its reason and end, and an admin', async () => {
    const s = setup();
    s.ctx.admin.suspend('u_Boss', 'Spam', Date.UTC(2026, 11, 3));
    await s.exec('user', 'show', 'Boss');
    expect(s.out).toContain('admin: yes');
    expect(s.out).toContain(
      'suspended: yes, until 2026-12-03T00:00:00.000Z: Spam',
    );
  });

  it('names an unknown player, and needs a name', async () => {
    const s = setup();
    expect(await s.exec('user', 'show', 'Nobody')).toBe(1);
    expect(s.err).toEqual(['No player named "Nobody".']);
    expect(await s.exec('user', 'show')).toBe(1);
    expect(await s.exec('user')).toBe(2);
    expect(await s.exec('user', 'frobnicate', 'Anna')).toBe(2);
  });
});

describe('`nova user suspend|unsuspend <name>`', () => {
  it('suspends for hours with a reason, ends the sessions and audits it', async () => {
    const s = setup();
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s1', 'u_Anna');
    expect(await s.exec('user', 'suspend', 'Anna', '24', 'Spam im Chat')).toBe(
      0,
    );
    expect(s.out).toEqual(['Anna is suspended for 24 hours; 1 session ended.']);
    expect(s.ctx.admin.suspension('u_Anna', s.ctx.now())).toMatchObject({
      reason: 'Spam im Chat',
    });
    expect(
      s.ctx.db.prepare('SELECT count(*) FROM sessions').pluck().get(),
    ).toBe(0);
    expect(s.audit()).toEqual([
      {
        category: 'admin.write',
        action: 'ban',
        outcome: 'ok',
        target: 'u_Anna',
        detail: {
          source: 'operator',
          reason: 'Spam im Chat',
          hours: 24,
          sessions: 1,
        },
      },
    ]);
  });

  it('suspends without an end for 0 hours, also an admin (the server manages admins)', async () => {
    const s = setup();
    expect(await s.exec('user', 'suspend', 'Boss', '0', 'Missbrauch')).toBe(0);
    expect(s.out).toEqual([
      'Boss is suspended until it is lifted; 0 sessions ended.',
    ]);
    expect(s.ctx.admin.suspension('u_Boss', s.ctx.now() + 9e12)).toBeDefined();
  });

  it('refuses hours outside 0 to 720, a missing reason and an unknown player', async () => {
    const s = setup();
    for (const args of [
      ['user', 'suspend', 'Anna', '721', 'x'],
      ['user', 'suspend', 'Anna', '-1', 'x'],
      ['user', 'suspend', 'Anna', '1.5', 'x'],
      ['user', 'suspend', 'Anna', 'abc', 'x'],
      ['user', 'suspend', 'Anna', '5'],
      ['user', 'suspend', 'Anna'],
      ['user', 'suspend', 'Nobody', '5', 'x'],
    ])
      expect(await s.exec(...args), args.join(' ')).toBe(1);
    expect(s.ctx.admin.suspension('u_Anna', s.ctx.now())).toBeUndefined();
    expect(s.audit()).toEqual([]);
  });

  it('lifts a suspension and audits it', async () => {
    const s = setup();
    await s.exec('user', 'suspend', 'Anna', '5', 'x');
    expect(await s.exec('user', 'unsuspend', 'Anna')).toBe(0);
    expect(s.out.at(-1)).toBe('Anna is no longer suspended.');
    expect(s.ctx.admin.suspension('u_Anna', s.ctx.now())).toBeUndefined();
    expect(s.audit().map((e) => e.action)).toEqual(['ban', 'unban']);
    expect(s.audit()[1]!.detail).toEqual({ source: 'operator' });
  });
});

describe('the reason of `nova user suspend` is cleaned and limited as the panel does (review of #636)', () => {
  const INPUTS: [string, string][] = [
    ['a right-to-left override', 'Spam\u202eevil'],
    ['zero-width and soft hyphen', 'a\u200bb\u00adc\u2060d'],
    ['a control character', 'Zeile\u0000eins\u001f'],
    ['too long', 'x'.repeat(500)],
    ['spaces around', '   Spam im Chat   '],
  ];

  /** What the panel stores for this reason (moderation.ts). */
  function panel(reason: string): string | undefined {
    const s = setup();
    const entry = { category: 'admin.write', action: 'ban' } as never;
    moderate(
      s.ctx,
      s.ctx.players.get('u_Boss')!,
      { player: 'u_Anna', reason, hours: 1 },
      entry,
    );
    return s.ctx.admin.suspension('u_Anna', s.ctx.now())?.reason;
  }

  it.each(INPUTS)(
    'stores the same reason as the panel: %s',
    async (_name, input) => {
      const s = setup();
      expect(await s.exec('user', 'suspend', 'Anna', '1', input)).toBe(0);
      const stored = s.ctx.admin.suspension('u_Anna', s.ctx.now())?.reason;
      expect(stored).toBe(panel(input));
      for (const bad of [
        '\u202e',
        '\u200b',
        '\u00ad',
        '\u2060',
        '\u0000',
        '\u001f',
      ])
        expect(stored, bad).not.toContain(bad);
      expect(stored!.length).toBeLessThanOrEqual(200);
      // The audit entry holds the cleaned reason too.
      expect(s.audit()[0]!.detail.reason).toBe(stored);
    },
  );

  it('cleans the words of the command line the same way', async () => {
    const s = setup();
    await s.exec(
      'user',
      'suspend',
      'Anna',
      '1',
      'Spam\u202e',
      'im',
      'Chat\u200b',
    );
    expect(s.ctx.admin.suspension('u_Anna', s.ctx.now())?.reason).toBe(
      'Spam im Chat',
    );
  });

  it('refuses a reason that is empty after cleaning, as the panel does', async () => {
    const s = setup();
    expect(await s.exec('user', 'suspend', 'Anna', '1', '\u200b\u202e')).toBe(
      1,
    );
    expect(s.ctx.admin.suspension('u_Anna', s.ctx.now())).toBeUndefined();
    expect(() => panel('\u200b\u202e')).toThrow('Bitte einen Grund angeben.');
    expect(s.audit()).toEqual([]);
  });
});

describe('`nova user logout-all <name>`', () => {
  it('ends every session and sign-in under way, and says how many', async () => {
    const s = setup();
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s1', 'u_Anna');
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s2', 'u_Anna');
    s.ctx.db
      .prepare('INSERT INTO sessions VALUES (?, ?, 9e9)')
      .run('s3', 'u_Boss');
    s.ctx.db
      .prepare(
        "INSERT INTO account_tokens (token_hash, user_id, purpose, expires) VALUES ('t', 'u_Anna', 'login', 9e9)",
      )
      .run();
    expect(await s.exec('user', 'logout-all', 'Anna')).toBe(0);
    expect(s.out).toEqual(['Anna is signed out everywhere: 2 sessions ended.']);
    expect(
      s.ctx.db.prepare('SELECT user_id FROM sessions').pluck().all(),
    ).toEqual(['u_Boss']);
    expect(
      s.ctx.db.prepare('SELECT count(*) FROM account_tokens').pluck().get(),
    ).toBe(0);
    expect(s.audit()).toEqual([
      {
        category: 'admin.write',
        action: 'logoutAll',
        outcome: 'ok',
        target: 'u_Anna',
        detail: { source: 'operator', sessions: 2 },
      },
    ]);
  });
});

describe('`nova password-link <name>`', () => {
  it('prints a link that sets a new password, once a minute, and keeps the token out of the audit log', async () => {
    const s = setup();
    expect(await s.exec('password-link', 'Anna')).toBe(0);
    expect(s.out[0]).toMatch(
      /^Link to set a new password for Anna, valid for 30 minutes:$/,
    );
    const link = s.out[1]!;
    expect(link).toMatch(/^https:\/\/game\.example\.org\/#reset=[\w-]{20,}$/);
    expect(await s.exec('password-link', 'Anna')).toBe(1);
    expect(s.err).toEqual([
      'A link for Anna was made less than a minute ago; wait and try again.',
    ]);
    const token = link.split('#reset=')[1]!;
    expect(JSON.stringify(s.audit())).not.toContain(token);
    expect(s.audit()).toEqual([
      {
        category: 'admin.write',
        action: 'passwordLink',
        outcome: 'ok',
        target: 'u_Anna',
        detail: { source: 'operator' },
      },
    ]);
  });

  it('refuses an account without an address, and an unknown player', async () => {
    const s = setup();
    addUser(s.ctx, 'Nomail', { email: null });
    expect(await s.exec('password-link', 'Nomail')).toBe(1);
    expect(s.err).toEqual(['Nomail has no address a link could be made for.']);
    expect(await s.exec('password-link', 'Nobody')).toBe(1);
  });
});

describe('`nova errors export` and `nova audit export`', () => {
  const listed = () => readdirSync(path.join(dir, 'exports'));

  it('write the ZIP of the error log into /data/exports, private, and audit it', async () => {
    const s = setup();
    expect(await s.exec('errors', 'export')).toBe(0);
    const [name] = listed();
    expect(name).toBe('nova-imperium-fehler-2026-11-25-2026-12-02.zip');
    const file = path.join(dir, 'exports', name!);
    expect(s.out).toEqual([`Export written: ${file}`]);
    const written = mine(file);
    expect(written.mode).toBe(0o600);
    expect(Object.keys(unzipSync(written.bytes)).sort()).toEqual([
      'audit.jsonl',
      'errors.jsonl',
      'reports.jsonl',
    ]);
    expect(s.audit().at(-1)).toMatchObject({
      category: 'admin.read',
      action: 'errorsExport',
      detail: { source: 'operator' },
    });
  });

  it('take a number of days', async () => {
    const s = setup();
    expect(await s.exec('errors', 'export', '--days', '30')).toBe(0);
    expect(listed()[0]).toBe('nova-imperium-fehler-2026-11-02-2026-12-02.zip');
    expect(await s.exec('errors', 'export', '--days', '0')).toBe(1);
    expect(await s.exec('errors', 'export', '--days', 'x')).toBe(1);
    expect(await s.exec('errors', 'export', '--days', '999')).toBe(1);
  });

  it('write the audit log as JSON Lines, with names and details', async () => {
    const s = setup();
    await s.exec('user', 'suspend', 'Anna', '1', 'x');
    expect(await s.exec('audit', 'export')).toBe(0);
    const [name] = listed();
    expect(name).toBe('nova-imperium-audit-2026-11-25-2026-12-02.jsonl');
    const lines = mine(path.join(dir, 'exports', name!))
      .bytes.toString('utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      action: 'ban',
      target: 'Anna',
      targetId: 'u_Anna',
      outcome: 'ok',
      detail: { source: 'operator', hours: 1 },
    });
    expect(strFromU8(new Uint8Array())).toBe('');
  });

  it('do not overwrite an export of the same name', async () => {
    const s = setup();
    await s.exec('audit', 'export');
    expect(await s.exec('audit', 'export')).toBe(1);
    expect(s.err[0]).toContain('exists');
  });

  it('need the words errors export / audit export', async () => {
    const s = setup();
    expect(await s.exec('errors')).toBe(2);
    expect(await s.exec('audit')).toBe(2);
  });
});

// #657 (owner's answer through the coordinator, 2026-12-03): the image smoke
// test compares the VAPID key over a restart, which the demo stack cannot ask
// the server for (web push needs an HTTPS address). `nova push key` prints the
// PUBLIC key by the code of the server (vapidKeys), never the private one.
describe('`nova push key`', () => {
  const stored = (session: ReturnType<typeof setup>) =>
    session.ctx.db
      .prepare(
        'SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys WHERE id = 1',
      )
      .get() as { publicKey: string; privateKey: string } | undefined;

  it('prints the public key, makes it as the server would when there is none, and prints the same one again', async () => {
    const session = setup();
    expect(stored(session)).toBeUndefined();
    expect(await session.exec('push', 'key')).toBe(0);
    const publicKey = vapidKeys(session.ctx).publicKey;
    expect(session.out).toEqual([publicKey]);
    expect(stored(session)?.publicKey).toBe(publicKey);
    session.out.length = 0;
    expect(await session.exec('push', 'key')).toBe(0);
    expect(session.out).toEqual([publicKey]);
    expect(session.err).toEqual([]);
  });

  it('never prints, stores in plain text or audits the private key', async () => {
    const session = setup();
    await session.exec('push', 'key');
    const privateKey = vapidKeys(session.ctx).privateKey;
    expect(privateKey.length).toBeGreaterThan(20);
    expect(stored(session)?.privateKey).not.toContain(privateKey);
    expect(session.ctx.vault.isSealed(stored(session)!.privateKey)).toBe(true);
    const everything = JSON.stringify([
      session.out,
      session.err,
      session.audit(),
      stored(session),
    ]);
    expect(everything).not.toContain(privateKey);
  });

  it('audits itself as an action of the operator', async () => {
    const session = setup();
    await session.exec('push', 'key');
    expect(
      session
        .audit()
        .map((item) => [item.category, item.action, item.outcome, item.detail]),
    ).toEqual([['admin.write', 'pushKey', 'ok', { source: 'operator' }]]);
  });

  it('refuses a key it cannot open with a message about the key file, and prints no key material', async () => {
    const session = setup();
    await session.exec('push', 'key');
    const privateKey = vapidKeys(session.ctx).privateKey;
    // The private key was sealed with another key: the file of the key is wrong or new.
    const other = createVault(Buffer.alloc(32, 9));
    session.ctx.db
      .prepare('UPDATE push_keys SET private_key = ? WHERE id = 1')
      .run(other.seal(privateKey, VAPID_PLACE));
    session.out.length = 0;
    expect(await session.exec('push', 'key')).toBe(1);
    expect(session.out).toEqual([]);
    expect(session.err).toHaveLength(1);
    expect(session.err[0]).toContain('NOVA_DATA_KEY_FILE');
    expect(
      JSON.stringify([session.out, session.err, session.audit()]),
    ).not.toContain(privateKey);
  });

  it('names the key file only when the key does not open: another failure has its own message, without its text', async () => {
    const session = setup();
    await session.exec('push', 'key');
    // The table is gone: no key file is the cause, and no text of the database is passed on.
    session.ctx.db.exec('DROP TABLE push_keys');
    session.out.length = 0;
    expect(await session.exec('push', 'key')).toBe(1);
    expect(session.out).toEqual([]);
    expect(session.err).toHaveLength(1);
    expect(session.err[0]).toContain('could not be read or made');
    expect(session.err[0]).toContain('the key file is not the cause');
    expect(session.err[0]).not.toContain('NOVA_DATA_KEY_FILE');
    expect(session.err[0]).not.toContain('push_keys');
  });
});
