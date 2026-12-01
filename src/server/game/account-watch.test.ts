// The detection of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01): two sessions from two addresses in one
// minute, judged by the known devices; one address and a contact; a
// confirmed pair; the automatic suspension on and off; the pause behind a
// proxy; nothing kept while the detection is off; 30 days.
import { describe, expect, it, vi } from 'vitest';
import { DAY } from '../audit.ts';
import type { Mark } from '../db/repos/account-watch.ts';
import type { Fleet } from '../../core/types.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { arrive } from './arrival.ts';
import {
  byPair,
  CONTACTS,
  DETECT,
  isSharing,
  KEEP,
  MINUTE,
  minuteOf,
  noteAction,
  noteContact,
  proxyWarning,
  raiseWarning,
  REASONS,
  reportCase,
  SUSPEND,
  SWEPT,
  sweepWatch,
  WARNING,
  WARNING_AT,
  WARNING_HOLD,
  WARNINGS,
  watchSwitches,
} from './account-watch.ts';

/** A moment of 2026-12-01 in UTC. */
const NOON = Date.UTC(2026, 11, 1, 12, 0, 30);

const mark = (
  session: string,
  address: string,
  device = 'pc',
  version = 'pc-1',
): Mark => ({ session, address, device, version });

/** A world with Anna, Bert and the admin Ada, the detection as given. */
function world(detect = 1, suspend = 0): TestCtx {
  const ctx = testCtx(NOON);
  addUser(ctx, 'Anna');
  addUser(ctx, 'Bert');
  addUser(ctx, 'Ada', { admin: true });
  ctx.admin.putSettings([
    [DETECT, detect],
    [SUSPEND, suspend],
  ]);
  return ctx;
}

const player = (ctx: TestCtx, name: string) => ctx.players.get(`u_${name}`)!;

/** Anna acts at <time> with <mark>. */
function acts(
  ctx: TestCtx,
  time: number,
  given: Mark,
  name = 'Anna',
  paused = false,
): void {
  ctx.clock.t = time;
  noteAction(ctx, player(ctx, name), given, paused);
}

const audits = (ctx: TestCtx, action: string) =>
  ctx.admin.auditEvents(
    {
      player: '',
      action,
      requestId: '',
      reference: '',
      outcome: '',
      since: 0,
      until: Number.MAX_SAFE_INTEGER,
      before: Number.MAX_SAFE_INTEGER,
    },
    50,
    0,
  ) as { target: string; detail: string; category: string }[];

describe('the switches', () => {
  it('are off by default, and „Automatisch sperren“ needs „Erkennung“', () => {
    const ctx = testCtx(NOON);
    expect(watchSwitches(ctx)).toEqual({ detect: false, suspend: false });
    ctx.admin.putSettings([[SUSPEND, 1]]);
    expect(watchSwitches(ctx)).toEqual({ detect: false, suspend: false });
    ctx.admin.putSettings([[DETECT, 1]]);
    expect(watchSwitches(ctx)).toEqual({ detect: true, suspend: true });
    ctx.admin.putSettings([[SUSPEND, 0]]);
    expect(watchSwitches(ctx)).toEqual({ detect: true, suspend: false });
  });
});

describe('sharing in one minute', () => {
  const known = (devices: string[]) => (device: string) =>
    devices.includes(device);

  it('is two sessions from two addresses with a device the account does not know', () => {
    expect(isSharing([mark('s1', 'a1'), mark('s2', 'a2')], known([]))).toBe(
      true,
    );
    expect(
      isSharing(
        [mark('s1', 'a1', 'pc'), mark('s2', 'a2', 'phone')],
        known(['pc']),
      ),
    ).toBe(true);
    expect(
      isSharing(
        [mark('s1', 'a1', 'phone'), mark('s2', 'a2', 'pc')],
        known(['pc']),
      ),
    ).toBe(true);
  });

  it('is not one person on a known PC and a known phone', () => {
    expect(
      isSharing(
        [mark('s1', 'a1', 'pc', 'pc-1'), mark('s2', 'a2', 'phone', 'phone-1')],
        known(['pc', 'phone']),
      ),
    ).toBe(false);
  });

  it('is the same known device with two browser versions at once', () => {
    expect(
      isSharing(
        [mark('s1', 'a1', 'pc', 'pc-1'), mark('s2', 'a2', 'pc', 'pc-2')],
        known(['pc']),
      ),
    ).toBe(true);
    expect(
      isSharing(
        [mark('s1', 'a1', 'pc', 'pc-1'), mark('s2', 'a2', 'pc', 'pc-1')],
        known(['pc']),
      ),
    ).toBe(false);
  });

  it('is not one session that changed its address, nor two sessions from one address', () => {
    expect(isSharing([mark('s1', 'a1'), mark('s1', 'a2')], known([]))).toBe(
      false,
    );
    expect(isSharing([mark('s1', 'a1'), mark('s2', 'a1')], known([]))).toBe(
      false,
    );
    expect(isSharing([mark('s1', 'a1')], known([]))).toBe(false);
    expect(isSharing([], known([]))).toBe(false);
    expect(
      isSharing(
        [mark('s1', 'a1'), mark('s1', 'a2'), mark('s2', 'a2', 'x')],
        known(['pc']),
      ),
    ).toBe(true);
  });
});

describe('the actions of an account', () => {
  it('report sharing for two sessions from two addresses in one minute, once a case', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'a1'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    acts(ctx, NOON + 20_000, mark('s2', 'a2'));
    const [found] = ctx.accountWatch.cases();
    expect(found).toMatchObject({
      kind: 'sharing',
      members: ['u_Anna'],
      first: NOON + 20_000,
      times: 1,
      detail: { minute: minuteOf(NOON) },
      closed: null,
    });
    acts(ctx, NOON + 25_000, mark('s2', 'a2'));
    expect(ctx.accountWatch.cases()).toMatchObject([
      { times: 2, last: NOON + 25_000 },
    ]);
    expect(audits(ctx, 'accountCase')).toMatchObject([
      {
        category: 'system',
        target: 'u_Anna',
        detail: JSON.stringify({ kind: 'sharing', members: ['u_Anna'] }),
      },
    ]);
  });

  it('report nothing for the same sessions in two different minutes', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'a1'));
    acts(ctx, NOON + MINUTE, mark('s2', 'a2'));
    expect(ctx.accountWatch.cases()).toEqual([]);
  });

  it('report nothing for a PC and a phone the account used on an earlier day', () => {
    const ctx = world();
    acts(ctx, NOON - DAY, mark('s0', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON - DAY + MINUTE, mark('s9', 'mobile', 'phone', 'phone-1'));
    acts(ctx, NOON, mark('s1', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON + 1000, mark('s2', 'mobile', 'phone', 'phone-1'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    // A device first seen today is not known yet ([V]).
    acts(ctx, NOON + 2000, mark('s3', 'other', 'tablet', 'tablet-1'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('report the known PC whose browser version differs between two sessions at once', () => {
    const ctx = world();
    acts(ctx, NOON - DAY, mark('s0', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON, mark('s1', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON + 1000, mark('s2', 'far', 'pc', 'pc-2'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('keep nothing while the detection is off, and nothing while paused', () => {
    for (const [detect, paused] of [
      [0, false],
      [1, true],
    ] as const) {
      const ctx = world(detect);
      acts(ctx, NOON, mark('s1', 'a1'), 'Anna', paused);
      acts(ctx, NOON + 1000, mark('s2', 'a2'), 'Anna', paused);
      expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
      expect(ctx.accountWatch.cases()).toEqual([]);
    }
  });
});

describe('the automatic suspension', () => {
  it('suspends the accounts of a new case until the admin decides, and ends their sessions', () => {
    const ctx = world(1, 1);
    ctx.players.addSession('h1', 'u_Anna', NOON + DAY);
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    for (const id of ['u_Anna', 'u_Bert'])
      expect(ctx.admin.suspension(id, NOON + 365 * DAY)).toEqual({
        reason: REASONS.multiple,
        until: null,
      });
    expect(ctx.players.sessionUser('h1', NOON)).toBeNull();
    expect(
      audits(ctx, 'accountSuspend').map((event) => [
        event.target,
        event.detail,
      ]),
    ).toEqual([
      ['u_Bert', JSON.stringify({ kind: 'multiple', sessions: 0 })],
      ['u_Anna', JSON.stringify({ kind: 'multiple', sessions: 1 })],
    ]);
  });

  it('suspends nobody when it is off, no admin, nobody twice and nobody for a case counted again', () => {
    const off = world(1, 0);
    reportCase(off, 'sharing', ['u_Anna'], {});
    expect(off.admin.suspension('u_Anna', NOON)).toBeUndefined();
    const on = world(1, 1);
    reportCase(on, 'multiple', ['u_Ada', 'u_Anna'], {});
    expect(on.admin.suspension('u_Ada', NOON)).toBeUndefined();
    on.admin.unsuspend('u_Anna');
    reportCase(on, 'multiple', ['u_Ada', 'u_Anna'], {});
    expect(on.admin.suspension('u_Anna', NOON)).toBeUndefined();
    on.admin.suspend('u_Bert', 'Eigener Grund', NOON + DAY);
    reportCase(on, 'sharing', ['u_Bert', 'u_Gone'], {});
    expect(on.admin.suspension('u_Bert', NOON)).toEqual({
      reason: 'Eigener Grund',
      until: NOON + DAY,
    });
    expect(audits(on, 'accountSuspend').map((event) => event.target)).toEqual([
      'u_Anna',
    ]);
    expect(REASONS.sharing).toContain('geteiltes Konto');
  });
});

describe('multiple accounts', () => {
  it('are kept as contacts only for a transport, an attack or a missile attack between two accounts', () => {
    const ctx = world();
    for (const mission of [
      'transport',
      'attack',
      'missile',
      'spy',
      'deploy',
      'hold',
    ])
      noteContact(ctx, 'u_Anna', 'u_Bert', mission, NOON);
    noteContact(ctx, 'u_Anna', 'u_Anna', 'attack', NOON);
    expect([...CONTACTS]).toEqual(['transport', 'attack', 'missile']);
    acts(ctx, NOON, mark('s1', 'same'));
    acts(ctx, NOON, mark('s2', 'same'), 'Bert');
    expect(
      ctx.accountWatch.sharedContacts(0).map((contact) => contact.kind),
    ).toEqual(['attack', 'missile', 'transport']);
    const off = world(0);
    noteContact(off, 'u_Anna', 'u_Bert', 'attack', NOON);
    expect(off.accountWatch.sharedContacts(0)).toEqual([]);
  });

  it('are reported by the sweep for one address and a contact, with the contacts', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'same'));
    acts(ctx, NOON + 1000, mark('s2', 'same'), 'Bert');
    noteContact(ctx, 'u_Bert', 'u_Anna', 'transport', NOON + 2000);
    ctx.clock.t = NOON + 3000;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.cases()).toMatchObject([
      {
        kind: 'multiple',
        members: ['u_Anna', 'u_Bert'],
        detail: {
          contacts: [{ sender: 'u_Bert', kind: 'transport', at: NOON + 2000 }],
        },
      },
    ]);
    expect(ctx.admin.setting(SWEPT)).toBe(NOON + 3001);
    // The next sweep looks only at newer contacts.
    ctx.clock.t = NOON + 4000;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 1 }]);
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack', NOON + 4500);
    ctx.clock.t = NOON + 5000;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.cases()).toMatchObject([
      {
        times: 2,
        detail: {
          contacts: [{ sender: 'u_Anna', kind: 'attack', at: NOON + 4500 }],
        },
      },
    ]);
  });

  it('are no case without a shared address, for a confirmed pair, while paused or off', () => {
    const apart = world();
    acts(apart, NOON, mark('s1', 'one'));
    acts(apart, NOON, mark('s2', 'two'), 'Bert');
    noteContact(apart, 'u_Anna', 'u_Bert', 'attack', NOON);
    sweepWatch(apart, false);
    expect(apart.accountWatch.cases()).toEqual([]);

    const paired = world();
    acts(paired, NOON, mark('s1', 'same'));
    acts(paired, NOON, mark('s2', 'same'), 'Bert');
    noteContact(paired, 'u_Anna', 'u_Bert', 'attack', NOON);
    paired.accountWatch.ask('u_Bert', 'u_Anna', NOON);
    paired.accountWatch.stamp('u_Anna', 'u_Bert', 'agreed', NOON);
    sweepWatch(paired, false);
    // Agreed by both is not enough: the admin confirms.
    expect(paired.accountWatch.cases()).toHaveLength(1);
    paired.accountWatch.close(paired.accountWatch.cases()[0]!.id, NOON);
    paired.accountWatch.stamp('u_Anna', 'u_Bert', 'confirmed', NOON);
    noteContact(paired, 'u_Anna', 'u_Bert', 'attack', NOON + 10);
    paired.clock.t = NOON + 20;
    sweepWatch(paired, false);
    expect(
      paired.accountWatch.cases().filter((found) => found.closed === null),
    ).toEqual([]);

    const paused = world();
    acts(paused, NOON, mark('s1', 'same'));
    acts(paused, NOON, mark('s2', 'same'), 'Bert');
    noteContact(paused, 'u_Anna', 'u_Bert', 'attack', NOON);
    sweepWatch(paused, true);
    expect(paused.accountWatch.cases()).toEqual([]);
    expect(paused.admin.setting(SWEPT)).toBeUndefined();
    // After the pause the contact still counts.
    sweepWatch(paused, false);
    expect(paused.accountWatch.cases()).toHaveLength(1);

    const off = world();
    acts(off, NOON, mark('s1', 'same'));
    acts(off, NOON, mark('s2', 'same'), 'Bert');
    noteContact(off, 'u_Anna', 'u_Bert', 'attack', NOON);
    off.admin.putSettings([[DETECT, 0]]);
    sweepWatch(off, false);
    expect(off.accountWatch.cases()).toEqual([]);
  });

  it('group the contacts by pair in either direction', () => {
    const contacts = [
      { sender: 'u_B', receiver: 'u_A', kind: 'attack', at: 1 },
      { sender: 'u_A', receiver: 'u_B', kind: 'transport', at: 2 },
      { sender: 'u_A', receiver: 'u_C', kind: 'attack', at: 3 },
    ];
    expect(byPair(contacts)).toEqual(
      new Map([
        ['u_A u_B', contacts.slice(0, 2)],
        ['u_A u_C', [contacts[2]]],
      ]),
    );
  });
});

describe('30 days', () => {
  it('after them the marks and contacts are gone, and the closed cases', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'same'));
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack', NOON);
    reportCase(ctx, 'sharing', ['u_Anna'], {});
    reportCase(ctx, 'sharing', ['u_Bert'], {});
    ctx.accountWatch.close(ctx.accountWatch.cases()[1]!.id, NOON);
    // Kept to the minute: the mark is of the minute of NOON.
    ctx.clock.t = minuteOf(NOON) + KEEP;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(1);
    ctx.clock.t = NOON + KEEP + MINUTE;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
    expect(ctx.accountWatch.sharedContacts(0)).toEqual([]);
    // The open case stays until the admin closes it.
    expect(ctx.accountWatch.cases().map((found) => found.members)).toEqual([
      ['u_Bert'],
    ]);
    expect(KEEP).toBe(30 * DAY);
  });
});

describe('the proxy warning', () => {
  it('stands for a day after it was last seen, and pauses the watch meanwhile', () => {
    const ctx = world();
    const notes: string[] = [];
    expect(proxyWarning(ctx)).toBeNull();
    acts(ctx, NOON, mark('s1', 'proxy'));
    expect(raiseWarning(ctx, 1, (text) => notes.push(text))).toBe(true);
    // The marks of the day were taken behind the proxy: gone.
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
    expect(notes).toEqual([WARNINGS[1]]);
    expect(proxyWarning(ctx)).toEqual({ code: 1, text: WARNINGS[1], at: NOON });
    ctx.clock.t = NOON + 30_000;
    expect(raiseWarning(ctx, 1, (text) => notes.push(text))).toBe(false);
    expect(ctx.admin.setting(WARNING_AT)).toBe(NOON);
    ctx.clock.t = NOON + MINUTE;
    expect(raiseWarning(ctx, 1, (text) => notes.push(text))).toBe(false);
    expect(ctx.admin.setting(WARNING_AT)).toBe(NOON + MINUTE);
    expect(notes).toHaveLength(1);
    ctx.clock.t = NOON + MINUTE + WARNING_HOLD;
    expect(proxyWarning(ctx)).not.toBeNull();
    ctx.clock.t += 1;
    expect(proxyWarning(ctx)).toBeNull();
    expect(WARNING_HOLD).toBe(DAY);
  });

  it('changes its kind and notes it again, and ignores an unknown kind', () => {
    const ctx = world();
    const notes: string[] = [];
    raiseWarning(ctx, 1, (text) => notes.push(text));
    expect(raiseWarning(ctx, 3, (text) => notes.push(text))).toBe(true);
    expect(proxyWarning(ctx)?.code).toBe(3);
    expect(notes).toEqual([WARNINGS[1], WARNINGS[3]]);
    ctx.admin.putSettings([[WARNING, 9]]);
    expect(proxyWarning(ctx)).toBeNull();
    for (const text of Object.values(WARNINGS))
      expect(text).toMatch(/Proxy|NOVA_TRUST_PROXY/);
  });
});

describe('a fleet that arrives (#540)', () => {
  /** Anna's transport to the planet of <owner>. */
  function transportTo(ctx: TestCtx, owner: string): void {
    addPlanet(ctx, 'u_Anna', { g: 1, s: 1, p: 5 });
    const target = addPlanet(ctx, owner, { g: 1, s: 2, p: 6 });
    const fleet: Fleet = {
      id: 'f1',
      owner: 'u_Anna',
      from: 'p1_1_5',
      fromC: { g: 1, s: 1, p: 5 },
      to: target.id,
      toC: { g: 1, s: 2, p: 6 },
      mission: 'transport',
      ships: { sc: 1 },
      cargo: { m: 10, c: 0, d: 0 },
      dep: NOON - 10,
      arr: NOON,
      ret: NOON + 10,
      state: 'out',
      recalled: false,
      fuel: 1,
    };
    ctx.fleets.save(fleet);
    arrive(ctx, fleet);
  }

  it('at the planet of another account is a contact, at an own planet none', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'same'));
    acts(ctx, NOON, mark('s2', 'same'), 'Bert');
    transportTo(ctx, 'u_Bert');
    expect(ctx.accountWatch.sharedContacts(0)).toEqual([
      { sender: 'u_Anna', receiver: 'u_Bert', kind: 'transport', at: NOON },
    ]);
    const own = world();
    acts(own, NOON, mark('s1', 'same'));
    transportTo(own, 'u_Anna');
    expect(own.db.prepare('SELECT * FROM account_contacts').all()).toEqual([]);
  });
});

describe('the fixed words and keys (#540)', () => {
  it('pin the reasons of a suspension and the keys of the settings', () => {
    expect(REASONS).toEqual({
      sharing:
        'Automatisch gesperrt: Verdacht auf ein geteiltes Konto. Die Spielleitung prüft den Fall.',
      multiple:
        'Automatisch gesperrt: Verdacht auf Mehrfachkonten. Die Spielleitung prüft den Fall.',
    });
    expect([DETECT, SUSPEND, SWEPT, WARNING, WARNING_AT]).toEqual([
      'accountDetect',
      'accountSuspend',
      'accountSwept',
      'proxyWarning',
      'proxyWarningAt',
    ]);
  });

  it('audit a suspension as a system event and end the login codes too', () => {
    const ctx = world(1, 1);
    const tokens = vi.spyOn(ctx.players, 'deleteLoginTokens');
    reportCase(ctx, 'sharing', ['u_Anna'], {});
    expect(tokens).toHaveBeenCalledWith('u_Anna');
    expect(audits(ctx, 'accountSuspend')).toMatchObject([
      { category: 'system', target: 'u_Anna' },
    ]);
  });

  it('takes a contact at the very time of the last sweep', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'same'));
    acts(ctx, NOON, mark('s2', 'same'), 'Bert');
    sweepWatch(ctx, false);
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack', NOON + 1);
    ctx.clock.t = NOON + 2;
    sweepWatch(ctx, false);
    expect(ctx.accountWatch.cases()).toHaveLength(1);
  });
});

describe('the repository of the watch (#540)', () => {
  it('keeps the accounts of a case sorted, one open case for either order', () => {
    const ctx = world();
    expect(
      ctx.accountWatch.report('multiple', ['u_Bert', 'u_Anna'], NOON, {}),
    ).toBe(true);
    expect(
      ctx.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON + 1, {}),
    ).toBe(false);
    expect(ctx.accountWatch.cases()).toMatchObject([
      { members: ['u_Anna', 'u_Bert'], times: 2, last: NOON + 1 },
    ]);
  });

  it('says whether it asked or ended a shared connection', () => {
    const ctx = world();
    expect(ctx.accountWatch.ask('u_Bert', 'u_Anna', NOON)).toBe(true);
    expect(ctx.accountWatch.ask('u_Anna', 'u_Bert', NOON)).toBe(false);
    expect(ctx.accountWatch.connection('u_Anna', 'u_Bert')).toMatchObject({
      low: 'u_Anna',
      high: 'u_Bert',
      asker: 'u_Bert',
    });
    expect(ctx.accountWatch.end('u_Bert', 'u_Anna')).toBe(true);
    expect(ctx.accountWatch.end('u_Bert', 'u_Anna')).toBe(false);
  });
});
