// The detection of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01; the security review of the coordinator): two
// sessions from two addresses in one minute, judged by the known devices
// after a learning period, known within 7 days; one address and a contact
// in any order; a confirmed pair; never an automatic suspension; the proxy
// warning that only warns; 30 days.
import { describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../../core/types.ts';
import { WARNINGS } from '../../core/account-watch-texts.ts';
import { DAY } from '../audit.ts';
import { deleteAccount } from '../delete-account.ts';
import type { Mark } from '../db/repos/account-watch.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import {
  byPair,
  dayOf,
  CONTACTS,
  DETECT,
  isSharing,
  KEEP,
  KNOWN_DAYS,
  LEARN_DAYS,
  MINUTE,
  minuteOf,
  noteAction,
  noteContact,
  proxyWarning,
  raiseWarning,
  reportCase,
  sweepWatch,
  WARNING,
  WARNING_AT,
  WARNING_HOLD,
  watchSwitches,
} from './account-watch.ts';
import { arrive } from './arrival.ts';

/** A moment of 2026-12-01 in UTC. */
const NOON = Date.UTC(2026, 11, 1, 12, 0, 30);

const mark = (session: string, address: string, device = 'pc'): Mark => ({
  session,
  address,
  device,
});

/** A world with Anna, Bert and the admin Ada, the switch as given. */
function world(detect = 1): TestCtx {
  const ctx = testCtx(NOON);
  addUser(ctx, 'Anna');
  addUser(ctx, 'Bert');
  addUser(ctx, 'Ada', { admin: true });
  ctx.admin.putSettings([[DETECT, detect]]);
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

describe('the switch', () => {
  it('is off by default; there is no switch to suspend (owner, 2026-12-01)', () => {
    const ctx = testCtx(NOON);
    expect(watchSwitches(ctx)).toEqual({ detect: false });
    ctx.admin.putSettings([[DETECT, 1]]);
    expect(watchSwitches(ctx)).toEqual({ detect: true });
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
        [mark('s1', 'a1', 'pc'), mark('s2', 'a2', 'phone')],
        known(['pc', 'phone']),
      ),
    ).toBe(false);
  });

  it('is not the same known device at once from two addresses: no sign of its own (owner, 2026-12-01)', () => {
    expect(
      isSharing(
        [mark('s1', 'a1', 'pc'), mark('s2', 'a2', 'pc')],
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
    acts(ctx, NOON, mark('s1', 'a1', 'tablet'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    acts(ctx, NOON + 20_000, mark('s2', 'a2', 'tablet'));
    const [found] = ctx.accountWatch.cases();
    expect(found).toMatchObject({
      kind: 'sharing',
      members: ['u_Anna'],
      first: NOON + 20_000,
      times: 1,
      detail: { minute: minuteOf(NOON) },
      closed: null,
    });
    acts(ctx, NOON + 25_000, mark('s2', 'a2', 'tablet'));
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
    learned(ctx, mark('s0', 'home', 'pc'));
    learned(ctx, mark('s9', 'mobile', 'phone'));
    acts(ctx, NOON, mark('s1', 'home', 'pc'));
    acts(ctx, NOON + 1000, mark('s2', 'mobile', 'phone'));
    expect(ctx.accountWatch.cases()).toEqual([]);
    acts(ctx, NOON + 2000, mark('s3', 'other', 'tablet'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('know a device seen on an earlier UTC day within the last 7 days, not before (owner, 2026-12-01)', () => {
    expect(KNOWN_DAYS).toBe(7);
    const ctx = world();
    // The learning days with the PC, then the tablet 8 days ago only.
    learned(ctx, mark('s0', 'home', 'pc'));
    ctx.accountWatch.mark(
      'u_Anna',
      minuteOf(NOON - 8 * DAY),
      mark('s0', 'home', 'tablet'),
    );
    acts(ctx, NOON, mark('s1', 'home', 'pc'));
    acts(ctx, NOON + 1000, mark('s2', 'far', 'tablet'));
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
    // Seen exactly 7 days before the day: known.
    const recent = world();
    learned(recent, mark('s0', 'home', 'pc'));
    recent.accountWatch.mark(
      'u_Anna',
      dayOf(NOON) - KNOWN_DAYS * DAY,
      mark('s0', 'home', 'tablet'),
    );
    acts(recent, NOON, mark('s1', 'home', 'pc'));
    acts(recent, NOON + 1000, mark('s2', 'far', 'tablet'));
    expect(recent.accountWatch.cases()).toEqual([]);
    // Seen earlier today only: not known.
    const today = world();
    learned(today, mark('s0', 'home', 'pc'));
    today.accountWatch.mark(
      'u_Anna',
      dayOf(NOON),
      mark('s0', 'home', 'tablet'),
    );
    acts(today, NOON, mark('s1', 'home', 'pc'));
    acts(today, NOON + 1000, mark('s2', 'far', 'tablet'));
    expect(today.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('report nothing for the same sessions in two different minutes', () => {
    const ctx = world();
    learned(ctx, mark('s0', 'home'));
    acts(ctx, NOON, mark('s1', 'a1', 'tablet'));
    acts(ctx, NOON + MINUTE, mark('s2', 'a2', 'tablet'));
    expect(ctx.accountWatch.cases()).toEqual([]);
  });
});

describe('no automatic suspension (owner, 2026-12-01)', () => {
  it('reports a case for the admin and suspends nobody, ends no session', () => {
    const ctx = world();
    ctx.players.addSession('h1', 'u_Anna', NOON + DAY);
    const tokens = vi.spyOn(ctx.players, 'deleteLoginTokens');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    for (const id of ['u_Anna', 'u_Bert'])
      expect(ctx.admin.suspension(id, NOON)).toBeUndefined();
    expect(ctx.players.sessionUser('h1', NOON)).not.toBeNull();
    expect(tokens).not.toHaveBeenCalled();
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 2 }]);
    expect(audits(ctx, 'accountCase')).toHaveLength(1);
    expect(audits(ctx, 'accountSuspend')).toEqual([]);
  });
});

describe('multiple accounts', () => {
  /** Anna and Bert acted from one address at <time>. */
  const oneAddress = (ctx: TestCtx, time = NOON): void => {
    acts(ctx, time, mark('s1', 'same'));
    acts(ctx, time, mark('s2', 'same'), 'Bert');
  };

  it('are kept as contacts for a transport, an attack, a missile attack, a deployment and a hold between two accounts, at the time they happen (owner, 2026-12-01)', () => {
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
    expect([...CONTACTS]).toEqual([
      'transport',
      'attack',
      'missile',
      'deploy',
      'hold',
    ]);
    oneAddress(ctx);
    expect(
      ctx.accountWatch.sharedContacts(0).map(({ kind, at }) => [kind, at]),
    ).toEqual([
      ['attack', NOON + 7],
      ['deploy', NOON + 7],
      ['hold', NOON + 7],
      ['missile', NOON + 7],
      ['transport', NOON + 7],
    ]);
    const off = world(0);
    noteContact(off, 'u_Anna', 'u_Bert', 'attack');
    expect(off.accountWatch.sharedContacts(0)).toEqual([]);
  });

  it('are reported by the sweep for one address and a transport, and suspend nobody', () => {
    const ctx = world();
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
    expect(ctx.admin.suspension('u_Anna', NOON)).toBeUndefined();
    expect(ctx.admin.suspension('u_Bert', NOON)).toBeUndefined();
    // A reported contact is not reported again.
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 1 }]);
  });

  it('count a later contact of the pair in the open case', () => {
    const ctx = world();
    oneAddress(ctx);
    noteContact(ctx, 'u_Anna', 'u_Bert', 'attack');
    noteContact(ctx, 'u_Anna', 'u_Bert', 'missile');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ kind: 'multiple' }]);
    noteContact(ctx, 'u_Bert', 'u_Anna', 'hold');
    sweepWatch(ctx);
    expect(ctx.accountWatch.cases()).toMatchObject([{ times: 2 }]);
    expect(ctx.admin.suspension('u_Bert', NOON)).toBeUndefined();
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
    expect(byPair(contacts)).toEqual([
      { members: ['u_A', 'u_B'], contacts: contacts.slice(0, 2) },
      { members: ['u_A', 'u_C'], contacts: [contacts[2]] },
    ]);
  });
});

describe('a case reported again (#574, review)', () => {
  it('continues a list, replaces another value, and keeps what the later report does not say', () => {
    const ctx = world();
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Anna', kind: 'attack', at: 1 }],
      note: 'first',
      kept: true,
      list: 'text',
    });
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Bert', kind: 'attack', at: 2 }],
      note: 'second',
      list: ['now', 'a list'],
    });
    expect(ctx.accountWatch.cases()[0]).toMatchObject({
      times: 2,
      detail: {
        contacts: [
          { sender: 'u_Anna', kind: 'attack', at: 1 },
          { sender: 'u_Bert', kind: 'attack', at: 2 },
        ],
        note: 'second',
        kept: true,
        list: ['now', 'a list'],
      },
    });
  });
});

describe('the pairs of byPair', () => {
  it('keep two pairs apart whose ids run into the same text when joined without a separator', () => {
    const contacts = [
      { sender: 'ab', receiver: 'c', kind: 'attack', at: 1 },
      { sender: 'a', receiver: 'bc', kind: 'attack', at: 2 },
    ];
    expect(byPair(contacts).map((pair) => pair.members)).toEqual([
      ['ab', 'c'],
      ['a', 'bc'],
    ]);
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
  it('pin the warnings and the keys of the settings', () => {
    expect(WARNINGS).toEqual({
      1: 'Fast alle Aktionen eines halben Tages kamen von einer einzigen Adresse. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
      2: 'Fast alle Aktionen eines halben Tages kamen von privaten Adressen. Wahrscheinlich gibt der Proxy die Adressen der Spieler nicht weiter (NOVA_TRUST_PROXY, X-Real-IP, PROXY-Protokoll).',
      3: 'Aktionen tragen X-Forwarded-For oder X-Real-IP, aber NOVA_TRUST_PROXY ist aus: Der Server sieht nur die Adresse des Proxys.',
    });
    expect([DETECT, WARNING, WARNING_AT]).toEqual([
      'accountDetect',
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

  it('appends the contacts of a later report to those of the open case, a closed case starts again (review of #574)', () => {
    const ctx = world();
    const one = { sender: 'u_Anna', kind: 'attack', at: NOON };
    const two = { sender: 'u_Bert', kind: 'spy', at: NOON + 5 };
    ctx.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON, {
      contacts: [one],
    });
    ctx.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON + 5, {
      contacts: [two],
    });
    expect(ctx.accountWatch.cases()).toMatchObject([
      { times: 2, detail: { contacts: [one, two] } },
    ]);
    // A detail that is no list is the latest one: the minute of sharing.
    ctx.accountWatch.report('sharing', ['u_Anna'], NOON, { minute: 1 });
    ctx.accountWatch.report('sharing', ['u_Anna'], NOON, { minute: 2 });
    expect(
      ctx.accountWatch.cases().find((c) => c.kind === 'sharing')?.detail,
    ).toEqual({ minute: 2 });
    const [open] = ctx.accountWatch.cases();
    ctx.accountWatch.close(open!.id, NOON + 9);
    ctx.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON + 10, {
      contacts: [two],
    });
    expect(
      ctx.accountWatch
        .cases()
        .filter((c) => c.kind === 'multiple' && c.closed === null)
        .map((c) => c.detail),
    ).toEqual([{ contacts: [two] }]);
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

describe('the deletion of an account (#540, owner, 2026-12-02, option 4)', () => {
  const GONE = '(gelöscht)';
  const audit = (ctx: TestCtx) =>
    (
      ctx.db
        .prepare(
          "SELECT target, detail FROM audit_events WHERE action = 'accountCase' ORDER BY id",
        )
        .all() as { target: string; detail: string }[]
    ).map((row) => ({ target: row.target, detail: JSON.parse(row.detail) }));

  it('removes the id from an open case of two and closes it, the audit line too', () => {
    const ctx = world();
    const contact = { sender: 'u_Bert', kind: 'attack', at: NOON };
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], { contacts: [contact] });
    deleteAccount(ctx, ctx.players.get('u_Bert')!, 'secret1');
    const [found] = ctx.accountWatch.cases();
    expect(found).toMatchObject({
      members: expect.arrayContaining(['u_Anna', GONE]),
      closed: expect.any(Number),
      detail: { contacts: [{ ...contact, sender: GONE }] },
    });
    expect(JSON.stringify(ctx.accountWatch.cases())).not.toContain('u_Bert');
    expect(JSON.stringify(audit(ctx))).not.toContain('u_Bert');
    expect(audit(ctx)).toHaveLength(1);
  });

  it('replaces the id in the members of the audit line and leaves the others', () => {
    const ctx = world();
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    deleteAccount(ctx, ctx.players.get('u_Bert')!, 'secret1');
    expect(audit(ctx)).toMatchObject([
      { detail: { members: ['u_Anna', GONE] } },
    ]);
  });

  it('leaves an audit line of a case without members as it was, and the other senders of a case', () => {
    const ctx = world();
    ctx.db
      .prepare(
        "INSERT INTO audit_events (time, actor, category, action, outcome, target, detail) VALUES (1, NULL, 'system', 'accountCase', 'ok', NULL, ?)",
      )
      .run(JSON.stringify({ note: 'u_Bert' }));
    const mine = { sender: 'u_Anna', kind: 'attack', at: NOON };
    const his = { sender: 'u_Bert', kind: 'attack', at: NOON };
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [mine, his, 5],
    });
    deleteAccount(ctx, ctx.players.get('u_Bert')!, 'secret1');
    expect(audit(ctx)[0]).toMatchObject({ detail: { note: 'u_Bert' } });
    expect(ctx.accountWatch.cases()[0]?.detail).toEqual({
      contacts: [mine, { ...his, sender: GONE }, 5],
    });
  });

  it('turns the target of the audit line of a case into the mark, only when it is the account', () => {
    const ctx = world();
    addUser(ctx, 'Cleo');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {});
    reportCase(ctx, 'multiple', ['u_Bert', 'u_Cleo'], {});
    deleteAccount(ctx, ctx.players.get('u_Bert')!, 'secret1');
    expect(audit(ctx).map((line) => line.target)).toEqual(['u_Anna', GONE]);
  });

  it('keeps the members in order and a case of another account open', () => {
    const ctx = world();
    addUser(ctx, 'Cleo');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    reportCase(ctx, 'sharing', ['u_Anna'], { minute: 1 });
    deleteAccount(ctx, ctx.players.get('u_Cleo')!, 'secret1');
    const byKind = Object.fromEntries(
      ctx.accountWatch.cases().map((c) => [c.kind, c]),
    );
    expect(byKind.multiple).toMatchObject({
      members: [GONE, 'u_Anna', 'u_Bert'],
      closed: null,
    });
    expect(byKind.sharing).toMatchObject({ members: ['u_Anna'], closed: null });
  });

  it('keeps the earliest first and the latest last of two cases that become one', () => {
    const ctx = world();
    addUser(ctx, 'Cleo');
    addUser(ctx, 'Dora');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    const early = ctx.clock.t;
    ctx.clock.t += 5_000;
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    ctx.clock.t += 5_000;
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    deleteAccount(ctx, ctx.players.get('u_Cleo')!, 'secret1');
    deleteAccount(ctx, ctx.players.get('u_Dora')!, 'secret1');
    const open = ctx.accountWatch.cases().filter((c) => c.closed === null);
    expect(open).toMatchObject([
      { first: early, last: early + 10_000, times: 3 },
    ]);
  });

  it('removes the id from an open case of three and leaves it open', () => {
    const ctx = world();
    addUser(ctx, 'Cleo');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    deleteAccount(ctx, ctx.players.get('u_Cleo')!, 'secret1');
    const [found] = ctx.accountWatch.cases();
    expect(found?.closed).toBeNull();
    expect([...found!.members].sort()).toEqual([GONE, 'u_Anna', 'u_Bert']);
    expect(JSON.stringify(audit(ctx))).not.toContain('u_Cleo');
  });

  it('closes a case of sharing of the deleted account', () => {
    const ctx = world();
    reportCase(ctx, 'sharing', ['u_Bert'], { minute: 1 });
    deleteAccount(ctx, ctx.players.get('u_Bert')!, 'secret1');
    expect(ctx.accountWatch.cases()).toMatchObject([
      { members: [GONE], closed: expect.any(Number) },
    ]);
  });

  it('merges two open cases that become the same', () => {
    const ctx = world();
    addUser(ctx, 'Cleo');
    addUser(ctx, 'Dora');
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    deleteAccount(ctx, ctx.players.get('u_Cleo')!, 'secret1');
    deleteAccount(ctx, ctx.players.get('u_Dora')!, 'secret1');
    const open = ctx.accountWatch.cases().filter((c) => c.closed === null);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ times: 2 });
  });
});
