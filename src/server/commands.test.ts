import { describe, expect, it } from 'vitest';
import { runCommand, USAGE } from './commands.ts';
import { addUser, testConfig, testCtx } from './test-helpers.ts';

function run(args: string[], mailer: Parameters<typeof runCommand>[2] = null) {
  const ctx = testCtx();
  addUser(ctx, 'Anna');
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    out: (l: string) => out.push(l),
    err: (l: string) => err.push(l),
  };
  return {
    ctx,
    out,
    err,
    exec: (a = args, m = mailer) => runCommand(ctx, testConfig(), m, a, io),
  };
}

describe('operator commands', () => {
  it('make a player admin and take it back', async () => {
    const r = run(['admin', 'anna']);
    expect(await r.exec()).toBe(0);
    expect(r.out).toEqual(['Anna is now admin.']);
    expect(r.ctx.players.byName('Anna')!.admin).toBe(true);
    expect(await r.exec(['admins'])).toBe(0);
    expect(r.out[1]).toBe('Anna');
    expect(await r.exec(['unadmin', 'Anna'])).toBe(0);
    expect(r.out[2]).toBe('Anna is no longer admin.');
    expect(await r.exec(['admins'])).toBe(0);
    expect(r.out[3]).toBe('No admin yet.');
  });

  it('list the names that hide a character or are one name, and change nothing (#618)', async () => {
    const r = run(['names']);
    expect(await r.exec()).toBe(0);
    expect(r.out).toEqual(['No name needs a look.']);
    addUser(r.ctx, 'An\u200bna');
    addUser(r.ctx, 'Émile');
    addUser(r.ctx, 'émile', { email: 'zwei@example.org' });
    expect(await r.exec()).toBe(0);
    expect(r.out.slice(1)).toEqual([
      [
        'hidden characters: An\\u{200b}na',
        'same name: Anna = An\\u{200b}na',
        'same name: Émile = émile',
      ].join('\n'),
    ]);
    expect(r.ctx.players.all().map((u) => u.name)).toEqual([
      'Anna',
      'An\u200bna',
      'Émile',
      'émile',
    ]);
    expect(
      r.ctx.db
        .prepare(
          "SELECT category, action, detail FROM audit_events WHERE action = 'names'",
        )
        .all(),
    ).toEqual([
      {
        category: 'admin.read',
        action: 'names',
        detail: '{"source":"operator"}',
      },
      {
        category: 'admin.read',
        action: 'names',
        detail: '{"source":"operator"}',
      },
    ]);
  });

  it('lists the names of guilds like those of players, with „guild“ in front (#626)', async () => {
    const r = run(['names']);
    addUser(r.ctx, 'Ben');
    addUser(r.ctx, 'Cleo');
    r.ctx.guilds.create('g1', 'AA', 'Outer Rim', '', 'u_Anna');
    r.ctx.guilds.create('g2', 'BB', 'ＯＵＴＥＲ ＲＩＭ', '', 'u_Ben');
    r.ctx.guilds.create('g3', 'CC', 'Gil\u200bde', '', 'u_Cleo');
    expect(await r.exec()).toBe(0);
    expect(r.out).toEqual([
      [
        'guild hidden characters: Gil\\u{200b}de',
        'guild same name: Outer Rim = ＯＵＴＥＲ ＲＩＭ',
      ].join('\n'),
    ]);
  });

  it('name an unknown player', async () => {
    const r = run(['admin', 'Bob']);
    expect(await r.exec()).toBe(1);
    expect(r.err).toEqual(['No player named "Bob".']);
    expect(await r.exec(['admin'])).toBe(1);
    expect(r.err[1]).toBe('No player named "".');
  });

  it('create an invitation and print the link', async () => {
    const sent: string[] = [];
    const r = run(
      ['invite', 'new@example.org'],
      async (m) => void sent.push(m.to),
    );
    expect(await r.exec()).toBe(0);
    expect(r.out[0]).toMatch(/^Invitation for new@example.org, valid until /);
    expect(r.out[1]).toMatch(/^http:\/\/localhost:8080\/#invite=/);
    expect(r.out[2]).toBe('The invitation mail was sent.');
    expect(sent).toEqual(['new@example.org']);
    expect(await r.exec(['invite', 'other@example.org'], null)).toBe(0);
    expect(r.out).toHaveLength(5);
  });

  it('report a failed mail but keep the invitation', async () => {
    const r = run(['invite', 'new@example.org'], async () =>
      Promise.reject(new Error('down')),
    );
    expect(await r.exec()).toBe(0);
    expect(r.err).toEqual([
      'The mail could not be sent (down); give the link yourself.',
    ]);
    expect(r.ctx.invitations.open(r.ctx.now())).toHaveLength(1);
  });

  it('report errors and the usage', async () => {
    const r = run(['invite', 'bad']);
    expect(await r.exec()).toBe(1);
    expect(r.err).toEqual(['Bitte eine gültige E-Mail-Adresse eingeben.']);
    expect(await r.exec(['help'])).toBe(2);
    expect(await r.exec([])).toBe(2);
    expect(r.err[1]).toBe(USAGE);
  });
});
