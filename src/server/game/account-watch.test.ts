// The detection of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01; the security review of the coordinator): two
// sessions from two addresses in one minute, judged by the known devices
// after a learning period; one address and a contact in any order; a
// confirmed pair; the automatic suspension, only for a transport; the proxy
// warning that only warns; 30 days.
import { describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../../core/types.ts';
import { DAY } from '../audit.ts';
import type { Mark } from '../db/repos/account-watch.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import {
  byPair,
  CONTACTS,
  DETECT,
  isSharing,
  KEEP,
  LEARN_DAYS,
  MINUTE,
  minuteOf,
  noteAction,
  noteContact,
  proxyWarning,
  raiseWarning,
  REASONS,
  reportCase,
  SUSPEND,
  SUSPENDING,
  sweepWatch,
  WARNING,
  WARNING_AT,
  WARNING_HOLD,
  WARNINGS,
  watchSwitches,
} from './account-watch.ts';
import { arrive } from './arrival.ts';

/** A moment of 2026-12-01 in UTC. */
const NOON = Date.UTC(2026, 11, 1, 12, 0, 30);

const mark = (
  session: string,
  address: string,
  device = 'pc',
  version = 'pc-1',
): Mark => ({ session, address, device, version });

/** A world with Anna, Bert and the admin Ada, the switches as given. */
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

/** <name> acts at <time> with <given>. */
function acts(ctx: TestCtx, time: number, given: Mark, name = 'Anna'): void {
  ctx.clock.t = time;
  noteAction(ctx, player(ctx, name), given);
}

/** <name> used <given> on each of the <days> days before NOON: the learning period. */
function learned(
  ctx: TestCtx,
  given: Mark,
  days = LEARN_DAYS,
  name = 'Anna',
): void {
  for (let back = days; back >= 1; back--)
    ctx.accountWatch.mark(`u_${name}`, minuteOf(NOON - back * DAY), given);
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
    learned(ctx, mark('s0', 'home'));
    acts(ctx, NOON, mark('s1', 'a1', 'tablet', 'tablet-1'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    acts(ctx, NOON + 20_000, mark('s2', 'a2', 'tablet', 'tablet-1'));
    const [found] = ctx.accountWatch.cases();
    expect(found).toMatchObject({
      kind: 'sharing',
      members: ['u_Anna'],
      first: NOON + 20_000,
      times: 1,
      detail: { minute: minuteOf(NOON) },
      closed: null,
    });
    acts(ctx, NOON + 25_000, mark('s2', 'a2', 'tablet', 'tablet-1'));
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

  it('report nothing in the learning period: fewer than 7 days with marks before the day', () => {
    expect(LEARN_DAYS).toBe(7);
    const ctx = world();
    learned(ctx, mark('s0', 'home'), LEARN_DAYS - 1);
    // A second mark on one of those days adds no day.
    ctx.accountWatch.mark(
      'u_Anna',
      minuteOf(NOON - DAY) + MINUTE,
      mark('s0', 'home'),
    );
    acts(ctx, NOON, mark('s1', 'a1', 'tablet'));
    acts(ctx, NOON + 1000, mark('s2', 'a2', 'tablet'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    // Today's marks count only from tomorrow on.
    expect(ctx.accountWatch.daysBefore('u_Anna', NOON + DAY)).toBe(LEARN_DAYS);
  });

  it('report nothing for a PC and a phone the account learned, but a device first seen today', () => {
    const ctx = world();
    learned(ctx, mark('s0', 'home', 'pc', 'pc-1'));
    learned(ctx, mark('s9', 'mobile', 'phone', 'phone-1'));
    acts(ctx, NOON, mark('s1', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON + 1000, mark('s2', 'mobile', 'phone', 'phone-1'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    acts(ctx, NOON + 2000, mark('s3', 'other', 'tablet', 'tablet-1'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('report the known PC whose browser version differs between two sessions at once', () => {
    const ctx = world();
    learned(ctx, mark('s0', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON, mark('s1', 'home', 'pc', 'pc-1'));
    acts(ctx, NOON + 1000, mark('s2', 'far', 'pc', 'pc-2'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('report nothing for the same sessions in two different minutes', () => {
    const ctx = world();
    learned(ctx, mark('s0', 'home'));
    acts(ctx, NOON, mark('s1', 'a1', 'tablet'));
    acts(ctx, NOON + MINUTE, mark('s2', 'a2', 'tablet'));
    expect(ctx.accountWatch.cases()).toEqual([]);
  });
});

describe('the automatic suspension', () => {
  it('suspends the accounts of a new case until the admin decides, and ends their sessions and codes', () => {
    const ctx = world(1, 1);
    ctx.players.addSession('h1', 'u_Anna', NOON + DAY);
    const tokens = vi.spyOn(ctx.players, 'deleteLoginTokens');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    for (const id of ['u_Anna', 'u_Bert'])
      expect(ctx.admin.suspension(id, NOON + 365 * DAY)).toEqual({
        reason: REASONS.multiple,
        until: null,
      });
    expect(ctx.players.sessionUser('h1', NOON)).toBeNull();
    expect(tokens.mock.calls).toEqual([['u_Anna'], ['u_Bert']]);
    expect(
      audits(ctx, 'accountSuspend').map((event) => [
        event.category,
        event.target,
        event.detail,
      ]),
    ).toEqual([
      ['system', 'u_Bert', JSON.stringify({ kind: 'multiple', sessions: 0 })],
      ['system', 'u_Anna', JSON.stringify({ kind: 'multiple', sessions: 1 })],
    ]);
  });

  it('suspends nobody when it is off, no admin, nobody twice, and not for a case counted again', () => {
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
  });

  it('suspends on every report with true, never with false', () => {
    const ctx = world(1, 1);
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {}, false);
    expect(ctx.admin.suspension('u_Anna', NOON)).toBeUndefined();
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {}, true);
    expect(ctx.admin.suspension('u_Anna', NOON)?.reason).toBe(REASONS.multiple);
    ctx.admin.unsuspend('u_Anna');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {}, true);
    expect(ctx.admin.suspension('u_Anna', NOON)?.reason).toBe(REASONS.multiple);
  });
});

describe('multiple accounts', () => {
  /** Anna and Bert acted from one address at <time>. */
  const oneAddress = (ctx: TestCtx, time = NOON): void => {
    acts(ctx, time, mark('s1', 'same'));
    acts(ctx, time, mark('s2', 'same'), 'Bert');
  };

  it('are kept as contacts only for a transport, an attack or a missile attack between two accounts, at the time they happen', () => {
    const ctx = world();
    ctx.clock.t = NOON + 7;
    for (const mission of [
      'transport',
      'attack',
      'missile',
      'spy',
      'deploy',
      'hold',
    ])
      noteContact(ctx, 'u_Anna', 'u_Bert', mission);
    noteContact(ctx, 'u_Anna', 'u_Anna', 'attack');
    expect([...CONTACTS]).toEqual(['transport', 'attack', 'missile']);
    expect([...SUSPENDING]).toEqual(['transport']);
    oneAddress(ctx);
    expect(
      ctx.accountWatch.sharedContacts(0).map(({ kind, at }) => [kind, at]),
    ).toEqual([
      ['attack', NOON + 7],
      ['missile', NOON + 7],
      ['transport', NOON + 7],
    ]);
    const off = world(0);
    noteContact(off, 'u_Anna', 'u_Bert', 'attack');
    expect(off.accountWatch.sharedContacts(0)).toEqual([]);
  });

  it('are reported by the sweep for one address and a transport, which suspends both', () => {
    const ctx = world(1, 1);
    oneAddress(ctx);
    ctx.clock.t = NOON + 2000;
    noteContact(ctx, 'u_Bert', 'u_Anna', 'transport');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([
      {
        kind: 'multiple',
        members: ['u_Anna', 'u_Bert'],
        detail: {
          contacts: [{ sender: 'u_Bert', kind: 'transport', at: NOON + 2000 }],
        },
      },
    ]);
    expect(ctx.admin.suspension('u_Anna', NOON)).toBeDefined();
    expect(ctx.admin.suspension('u_Bert', NOON)).toBeDefined();
    // A reported contact is not reported again.
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 1 }]);
  });

  it('are a case for an attack, but never suspend: not the attacker, not the defender', () => {
    const ctx = world(1, 1);
    oneAddress(ctx);
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack');
    noteContact(ctx, 'u_Anna', 'u_Bert', 'missile');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'multiple' }]);
    expect(ctx.admin.suspension('u_Anna', NOON)).toBeUndefined();
    expect(ctx.admin.suspension('u_Bert', NOON)).toBeUndefined();
    // A later transport of the pair is new evidence: it suspends.
    noteContact(ctx, 'u_Bert', 'u_Anna', 'transport');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 2 }]);
    expect(ctx.admin.suspension('u_Bert', NOON)).toBeDefined();
  });

  it('suspend for a transport next to an attack in the same sweep', () => {
    const ctx = world(1, 1);
    oneAddress(ctx);
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack');
    noteContact(ctx, 'u_Bert', 'u_Anna', 'transport');
    sweepWatch(ctx);
    expect(ctx.admin.suspension('u_Anna', NOON)).toBeDefined();
  });

  it('are found in either order: a contact first, the shared address later', () => {
    const ctx = world();
    noteContact(ctx, 'u_Anna', 'u_Bert', 'transport');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toEqual([]);
    ctx.clock.t = NOON + DAY;
    oneAddress(ctx, NOON + DAY);
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toHaveLength(1);
  });

  it('are no case without a shared address, for a confirmed pair, or while off', () => {
    const apart = world();
    acts(apart, NOON, mark('s1', 'one'));
    acts(apart, NOON, mark('s2', 'two'), 'Bert');
    noteContact(apart, 'u_Anna', 'u_Bert', 'attack');
    sweepWatch(apart);
    expect(apart.accountWatch.cases()).toEqual([]);

    const paired = world();
    oneAddress(paired);
    noteContact(paired, 'u_Anna', 'u_Bert', 'attack');
    paired.accountWatch.ask('u_Bert', 'u_Anna', NOON);
    paired.accountWatch.stamp('u_Anna', 'u_Bert', 'agreed', NOON);
    sweepWatch(paired);
    // Agreed by both is not enough: the admin confirms.
    expect(paired.accountWatch.cases()).toHaveLength(1);
    paired.accountWatch.close(paired.accountWatch.cases()[0]!.id, NOON);
    paired.accountWatch.stamp('u_Anna', 'u_Bert', 'confirmed', NOON);
    noteContact(paired, 'u_Anna', 'u_Bert', 'attack');
    sweepWatch(paired);
    expect(
      paired.accountWatch.cases().filter((found) => found.closed === null),
    ).toEqual([]);

    const off = world();
    oneAddress(off);
    noteContact(off, 'u_Anna', 'u_Bert', 'attack');
    off.admin.putSettings([[DETECT, 0]]);
    sweepWatch(off);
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
  it('after them the marks, contacts and refusals are gone, and the closed cases', () => {
    const ctx = world();
    acts(ctx, NOON, mark('s1', 'same'));
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack');
    ctx.accountWatch.ask('u_Anna', 'u_Bert', NOON);
    ctx.accountWatch.refuse('u_Bert', 'u_Anna', NOON);
    reportCase(ctx, 'sharing', ['u_Anna'], {});
    reportCase(ctx, 'sharing', ['u_Bert'], {});
    ctx.accountWatch.close(ctx.accountWatch.cases()[1]!.id, NOON);
    // Kept to the minute: the mark is of the minute of NOON.
    ctx.clock.t = minuteOf(NOON) + KEEP;
    sweepWatch(ctx);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(1);
    ctx.clock.t = NOON + KEEP + MINUTE;
    sweepWatch(ctx);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
    expect(ctx.db.prepare('SELECT * FROM account_contacts').all()).toEqual([]);
    expect(ctx.accountWatch.connection('u_Anna', 'u_Bert')).toBeUndefined();
    // The open case stays until the admin closes it.
    expect(ctx.accountWatch.cases().map((found) => found.members)).toEqual([
      ['u_Bert'],
    ]);
    expect(KEEP).toBe(30 * DAY);
  });
});

describe('the proxy warning', () => {
  it('stands for a day after it was last seen, and only warns: the marks stay', () => {
    const ctx = world();
    const notes: string[] = [];
    expect(proxyWarning(ctx)).toBeNull();
    acts(ctx, NOON, mark('s1', 'proxy'));
    expect(raiseWarning(ctx, 1, (text) => notes.push(text))).toBe(true);
    expect(ctx.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(1);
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
  });
});

describe('the fixed words and keys (#540)', () => {
  it('pin the reasons, the warnings and the keys of the settings', () => {
    expect(REASONS).toEqual({
      sharing:
        'Automatisch gesperrt: Verdacht auf ein geteiltes Konto. Die Spielleitung prüft den Fall.',
      multiple:
        'Automatisch gesperrt: Verdacht auf Mehrfachkonten. Die Spielleitung prüft den Fall.',
    });
    expect(WARNINGS).toEqual({
      1: 'Fast alle Aktionen eines Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
      2: 'Fast alle Aktionen eines Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
      3: 'Aktionen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
    });
    expect([DETECT, SUSPEND, WARNING, WARNING_AT]).toEqual([
      'accountDetect',
      'accountSuspend',
      'proxyWarning',
      'proxyWarningAt',
    ]);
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

  it('asks, refuses, counts the open requests and ends a shared connection', () => {
    const ctx = world();
    expect(ctx.accountWatch.ask('u_Bert', 'u_Anna', NOON)).toBe(true);
    expect(ctx.accountWatch.ask('u_Anna', 'u_Bert', NOON)).toBe(false);
    expect(ctx.accountWatch.openAsks('u_Bert')).toBe(1);
    expect(ctx.accountWatch.openAsks('u_Anna')).toBe(0);
    expect(ctx.accountWatch.connection('u_Anna', 'u_Bert')).toMatchObject({
      low: 'u_Anna',
      high: 'u_Bert',
      asker: 'u_Bert',
      refused: null,
    });
    ctx.accountWatch.refuse('u_Anna', 'u_Bert', NOON + 5);
    expect(ctx.accountWatch.openAsks('u_Bert')).toBe(0);
    expect(ctx.accountWatch.connectionsOf('u_Anna')).toEqual([]);
    expect(ctx.accountWatch.connection('u_Bert', 'u_Anna')?.refused).toBe(
      NOON + 5,
    );
    expect(ctx.accountWatch.end('u_Bert', 'u_Anna')).toBe(true);
    expect(ctx.accountWatch.end('u_Bert', 'u_Anna')).toBe(false);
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
    expect(ctx.accountWatch.sharedContacts(0)).toMatchObject([
      { sender: 'u_Anna', receiver: 'u_Bert', kind: 'transport', at: NOON },
    ]);
    const own = world();
    transportTo(own, 'u_Anna');
    expect(own.db.prepare('SELECT * FROM account_contacts').all()).toEqual([]);
  });
});
