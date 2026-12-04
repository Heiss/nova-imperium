import { scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as auth from './auth.ts';
import { clean } from './game/context.ts';
import { addUser, testConfig, testCtx } from './test-helpers.ts';
import { fast, HOSTILE, sameOn } from '../test/redos.ts';
import { PLANET_NAME_ERROR } from '../core/planet-name-texts.ts';
import { PLAYER_NAME_ERROR } from '../core/player-name-texts.ts';

const cfg = testConfig();
const DAY = 86400000;
const tokenOf = (link: string): string => link.split('#invite=')[1]!;

function invited(ctx = testCtx(), email = 'new@example.org') {
  const { link, invitation } = auth.createInvitation(ctx, cfg, null, email);
  return { ctx, token: tokenOf(link), invitation };
}

const reg = (
  token: string,
  over: Partial<auth.Registration> = {},
): auth.Registration => ({
  token,
  name: 'Neu',
  password: 'registration-passphrase',
  planet: 'Welt',
  gal: 2,
  ...over,
});

describe('passwords and tokens', () => {
  it('hash with scrypt and compare in constant time', () => {
    const u = { salt: 's', pw: auth.hashPassword('abc', 's') } as never;
    expect(auth.passwordMatches(u, 'abc')).toBe(true);
    expect(auth.passwordMatches(u, 'abd')).toBe(false);
    expect(auth.passwordMatches({ salt: 's', pw: 'ab' } as never, 'abc')).toBe(
      false,
    );
    expect(auth.hashToken('x')).toBe(
      '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881',
    );
    expect(auth.newToken()).toMatch(/^[\w-]{43}$/);
    expect(auth.newToken()).not.toBe(auth.newToken());
  });
});

describe('invitations', () => {
  it('put the token in the link fragment and store only its hash', () => {
    const { ctx, token, invitation } = invited();
    expect(auth.inviteLink(cfg, 'abc')).toBe(
      'http://localhost:8080/#invite=abc',
    );
    expect(invitation).toMatchObject({
      email: 'new@example.org',
      created: ctx.now(),
      expires: ctx.now() + 7 * DAY,
    });
    expect(invitation.tokenHash).toBe(auth.hashToken(token));
    expect(
      JSON.stringify(ctx.db.prepare('SELECT * FROM invitations').all()),
    ).not.toContain(token);
    expect(auth.openInvitation(ctx, token).id).toBe(invitation.id);
  });

  it('check the address and replace an open invitation of the same address', () => {
    const ctx = testCtx();
    expect(() => auth.createInvitation(ctx, cfg, null, 'nope')).toThrow(
      'gültige E-Mail',
    );
    expect(() => auth.createInvitation(ctx, cfg, null, 'a@b')).toThrow(
      'gültige E-Mail',
    );
    addUser(ctx, 'Anna');
    expect(() =>
      auth.createInvitation(ctx, cfg, null, 'ANNA@example.org'),
    ).toThrow('spielt schon');
    const first = invited(ctx, ' New@Example.org ');
    expect(first.invitation.email).toBe('new@example.org');
    const second = invited(ctx);
    expect(() => auth.openInvitation(ctx, first.token)).toThrow('ungültig');
    expect(auth.openInvitation(ctx, second.token).email).toBe(
      'new@example.org',
    );
  });

  it('expire', () => {
    const { ctx, token } = invited();
    ctx.clock.t += 7 * DAY - 1;
    expect(auth.openInvitation(ctx, token)).toBeTruthy();
    ctx.clock.t += 1;
    expect(() => auth.openInvitation(ctx, token)).toThrow('abgelaufen');
    expect(() => auth.openInvitation(ctx, undefined)).toThrow('ungültig');
  });
});

describe('registration', () => {
  it('creates a player with the address of the invitation, never an admin', () => {
    const { ctx, token } = invited();
    const u = auth.register(ctx, reg(token));
    expect(u).toMatchObject({
      name: 'Neu',
      email: 'new@example.org',
      admin: false,
      probes: 1,
    });
    expect(auth.passwordMatches(u, 'registration-passphrase')).toBe(true);
    const p = ctx.planets.home(u.id)!;
    expect(p).toMatchObject({ name: 'Welt', g: 2 });
    expect(() => auth.register(ctx, reg(token, { name: 'Zwei' }))).toThrow(
      'schon benutzt',
    );
  });

  it('shows a new player the explanation texts behind the (?) icon (#63, D2)', () => {
    const { ctx, token } = invited();
    const u = auth.register(ctx, reg(token));
    expect(u.explain).toBe('icon');
    expect(ctx.players.get(u.id)!.explain).toBe('icon');
  });

  it('refuses a name or a planet name longer than 20 characters, nothing cut (#581)', () => {
    const { ctx: context, token } = invited();
    expect(() =>
      auth.register(context, reg(token, { name: 'x'.repeat(21) })),
    ).toThrow(PLAYER_NAME_ERROR.long);
    expect(() =>
      auth.register(context, reg(token, { planet: 'y'.repeat(21) })),
    ).toThrow(PLANET_NAME_ERROR.long);
    expect(context.players.byName('x'.repeat(20))).toBeNull();
    const account = auth.register(
      context,
      reg(token, { name: 'x'.repeat(20), planet: 'y'.repeat(20) }),
    );
    expect(account.name).toBe('x'.repeat(20));
    expect(context.planets.home(account.id)!.name).toBe('y'.repeat(20));
  });

  it('counts a name in grapheme clusters: 11 emoji are 11 characters, 21 are too many (#581)', () => {
    const { ctx: context, token } = invited();
    const smile = '\u{1F600}';
    expect(() =>
      auth.register(context, reg(token, { name: smile.repeat(21) })),
    ).toThrow(PLAYER_NAME_ERROR.long);
    expect(() =>
      auth.register(context, reg(token, { planet: smile.repeat(21) })),
    ).toThrow(PLANET_NAME_ERROR.long);
    const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
    const account = auth.register(
      context,
      reg(token, { name: smile.repeat(11), planet: family.repeat(20) }),
    );
    expect(account.name).toBe(smile.repeat(11));
    expect(context.planets.home(account.id)!.name).toBe(family.repeat(20));
  });

  it('refuses a flood of marks and joiners as a too long name, nothing stored (#581)', () => {
    const { ctx: context, token } = invited();
    const flood = 'ab' + '\u0301'.repeat(30000);
    const chain = '\u{1F468}\u200d'.repeat(10000) + '\u{1F468}';
    for (const name of [flood, chain])
      expect(() => auth.register(context, reg(token, { name }))).toThrow(
        PLAYER_NAME_ERROR.long,
      );
    expect(() => auth.register(context, reg(token, { planet: flood }))).toThrow(
      PLANET_NAME_ERROR.long,
    );
    expect(() => auth.register(context, reg(token, { planet: chain }))).toThrow(
      PLANET_NAME_ERROR.long,
    );
  });

  it('uses defaults for planet name and galaxy', () => {
    const { ctx, token } = invited();
    const u = auth.register(ctx, reg(token, { planet: '', gal: 99 }));
    expect(ctx.planets.home(u.id)).toMatchObject({
      name: 'Heimatplanet',
      g: 2,
    });
  });

  it('checks name and password', () => {
    const { ctx, token } = invited();
    addUser(ctx, 'Anna');
    expect(() => auth.register(ctx, reg(token, { name: 'A' }))).toThrow(
      'mindestens 2 Zeichen',
    );
    expect(() => auth.register(ctx, reg(token, { password: '12345' }))).toThrow(
      'mindestens 15 Zeichen',
    );
    expect(() =>
      auth.register(ctx, reg(token, { password: 'x'.repeat(201) })),
    ).toThrow('höchstens 200');
    expect(() => auth.register(ctx, reg(token, { name: 'anna' }))).toThrow(
      'schon vergeben',
    );
    expect(
      auth.register(
        ctx,
        reg(token, { name: 'Ab', password: 'a long passphrase' }),
      ).name,
    ).toBe('Ab');
  });

  // The 11 characters of #618; one scrypt for all of them (#483), the single
  // characters go straight to the normalizer the registration calls.
  const HIDDEN = [
    '\u202e',
    '\u2066',
    '\u200b',
    '\u2060',
    '\ufeff',
    '\u0085',
    '\u200e',
    '\u200f',
    '\u2028',
    '\u2029',
    '\u00ad',
  ];

  it('cleans each bidi control or mark, separator, soft hyphen, invisible character and C1 control out of a name (#618)', () => {
    expect(HIDDEN).toHaveLength(11);
    for (const char of HIDDEN) expect(clean(`Ad${char}min`)).toBe('Admin');
    expect(clean(`Ad${HIDDEN.join('')}min`)).toBe('Admin');
  });

  it('registers a name with all 11 hidden characters in it as the name without them (#618)', () => {
    const { ctx, token } = invited();
    expect(
      auth.register(ctx, reg(token, { name: `Ad${HIDDEN.join('')}min` })).name,
    ).toBe('Admin');
  });

  it('refuses a name that is nothing but hidden characters (#618)', () => {
    const { ctx, token } = invited();
    expect(() =>
      auth.register(ctx, reg(token, { name: '\u200b\u200c\u202e\u2066' })),
    ).toThrow('mindestens 2 Zeichen');
    expect(() => auth.register(ctx, reg(token, { name: 'A\u200b' }))).toThrow(
      'mindestens 2 Zeichen',
    );
  });

  it.each([
    ['a name that differs by a hidden character', 'An\u200bna'],
    ['a name that differs by a bidi override', 'An\u202ena'],
    ['a name that differs by non-ASCII case', 'ÉMILE'],
    ['a name in full-width letters', 'Ａｎｎａ'],
    ['a name that folds like ss', 'STRASSE'],
  ])('refuses %s as taken (#618)', (_what, name) => {
    const { ctx, token } = invited();
    addUser(ctx, 'Anna');
    addUser(ctx, 'émile');
    addUser(ctx, 'straße');
    expect(() => auth.register(ctx, reg(token, { name }))).toThrow(
      'Der Name ist schon vergeben.',
    );
  });

  it('keeps names apart that only look alike in another script, for now (#618)', () => {
    const { ctx, token } = invited();
    addUser(ctx, 'Anna');
    expect(auth.register(ctx, reg(token, { name: 'Аnna' })).name).toBe('Аnna');
  });

  it('refuses an address that got an account meanwhile', () => {
    const { ctx, token } = invited();
    addUser(ctx, 'Other', { email: 'new@example.org' });
    expect(() => auth.register(ctx, reg(token))).toThrow('spielt schon');
  });
});

describe('login and sessions', () => {
  it('logs in by name in any case', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    expect(auth.login(ctx, 'anna', 'secret1').name).toBe('Anna');
    expect(() => auth.login(ctx, 'Anna', 'wrong')).toThrow(
      'Name oder Passwort falsch.',
    );
    expect(() => auth.login(ctx, 'Nobody', 'secret1')).toThrow(
      'Name oder Passwort falsch.',
    );
    expect(() => auth.login(ctx, undefined, undefined)).toThrow(
      'Name oder Passwort falsch.',
    );
  });

  it('upgrades an existing scrypt password without requiring a reset', () => {
    const ctx = testCtx();
    const old = scryptSync('secret1', 'old-salt', 64).toString('hex');
    const user = addUser(ctx, 'Anna', { salt: 'old-salt', pw: old });
    expect(auth.login(ctx, 'Anna', 'secret1').pw).toMatch(/^scrypt-v2:/);
    expect(ctx.players.get(user.id)?.salt).not.toBe('old-salt');
    expect(auth.login(ctx, 'Anna', 'secret1').id).toBe(user.id);
  });

  it('keeps a session for the configured days', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const token = auth.startSession(ctx, cfg, 'u_Anna');
    expect(auth.sessionUser(ctx, token)?.name).toBe('Anna');
    expect(auth.sessionUser(ctx, undefined)).toBeNull();
    expect(auth.sessionUser(ctx, 'forged')).toBeNull();
    // Remembering is the default: the session lasts the days, not hours.
    ctx.clock.t += 30 * DAY - 1;
    expect(auth.sessionUser(ctx, token)?.name).toBe('Anna');
    ctx.clock.t += 1;
    expect(auth.sessionUser(ctx, token)).toBeNull();
    const t2 = auth.startSession(ctx, cfg, 'u_Anna');
    auth.endSession(ctx, t2);
    auth.endSession(ctx, undefined);
    expect(auth.sessionUser(ctx, t2)).toBeNull();
  });
});

describe('a session without „angemeldet bleiben“ (#619)', () => {
  it('ends after twelve hours', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const token = auth.startSession(ctx, cfg, 'u_Anna', false);
    ctx.clock.t += 12 * 3_600_000 - 1;
    expect(auth.sessionUser(ctx, token)?.name).toBe('Anna');
    ctx.clock.t += 1;
    expect(auth.sessionUser(ctx, token)).toBeNull();
  });
});

describe('the address of an invitation in linear time (#367)', () => {
  it('is checked as the expression with two open runs checked it', () => {
    const OLD = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
    sameOn(['a', '.', '@', ' ', ',', 'b'], (email) => {
      expect(auth.EMAIL.test(email)).toBe(OLD.test(email));
    });
  });

  it('checks a domain of many dots fast (before: about 3 s)', () => {
    expect(fast(() => auth.EMAIL.test(`a@${'.'.repeat(HOSTILE)}@`))).toBe(
      false,
    );
  });
});
