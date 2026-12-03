// The detection of account sharing and multiple accounts (#540, owner,
// 2026-11-30 and 2026-12-01; the security review of the coordinator): two
// sessions from two addresses in one minute, judged by the known devices
// after a learning period, known within 7 days; one address and a contact
// in any order; a confirmed pair; never an automatic suspension; the proxy
// warning that only warns; 30 days.
import { describe, expect, it, vi } from 'vitest';
import { WARNINGS } from '../../core/account-watch-texts.ts';
import { DAY, record } from '../audit.ts';
import { deleteAccount } from '../delete-account.ts';
import type { Mark } from '../db/repos/account-watch.ts';
import {
  addPlanet,
  addUser,
  testCtx,
  type TestCtx,
  setClock,
} from '../test-helpers.ts';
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
import { runAction } from './dispatch.ts';

/** A moment of 2026-12-01 in UTC. */
const NOON = Date.UTC(2026, 11, 1, 12, 0, 30);

const mark = (session: string, address: string, device = 'pc'): Mark => ({
  session,
  address,
  device,
});

/** A world with Anna, Bert and the admin Ada, the switch as given. */
function world(detect = 1): TestCtx {
  const context = testCtx(NOON);
  addUser(context, 'Anna');
  addUser(context, 'Bert');
  addUser(context, 'Ada', { admin: true });
  context.admin.putSettings([[DETECT, detect]]);
  return context;
}

const player = (context: TestCtx, name: string) =>
  context.players.get(`u_${name}`)!;

/** <name> acts at <time> with <given>. */
function acts(
  context: TestCtx,
  time: number,
  given: Mark,
  name = 'Anna',
): void {
  setClock(context, time);
  noteAction(context, player(context, name), given);
}

/** <name> used <given> on each of the <days> days before NOON: the learning period. */
function learned(
  context: TestCtx,
  given: Mark,
  days = LEARN_DAYS,
  name = 'Anna',
): void {
  for (let back = days; back >= 1; back--)
    context.accountWatch.mark(`u_${name}`, minuteOf(NOON - back * DAY), given);
}

const audits = (context: TestCtx, action: string) =>
  context.admin.auditEvents(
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
    const context = testCtx(NOON);
    expect(watchSwitches(context)).toEqual({ detect: false });
    context.admin.putSettings([[DETECT, 1]]);
    expect(watchSwitches(context)).toEqual({ detect: true });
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
    const context = world();
    learned(context, mark('s0', 'home'));
    acts(context, NOON, mark('s1', 'a1', 'tablet'));
    expect(context.accountWatch.cases()).toEqual([]);
    acts(context, NOON + 20_000, mark('s2', 'a2', 'tablet'));
    const [found] = context.accountWatch.cases();
    expect(found).toMatchObject({
      kind: 'sharing',
      members: ['u_Anna'],
      first: NOON + 20_000,
      times: 1,
      detail: { minute: minuteOf(NOON) },
      closed: null,
    });
    acts(context, NOON + 25_000, mark('s2', 'a2', 'tablet'));
    expect(context.accountWatch.cases()).toMatchObject([
      { times: 2, last: NOON + 25_000 },
    ]);
    expect(audits(context, 'accountCase')).toMatchObject([
      {
        category: 'system',
        target: 'u_Anna',
        detail: JSON.stringify({ kind: 'sharing', members: ['u_Anna'] }),
      },
    ]);
  });

  it('report nothing in the learning period: fewer than 7 days with marks before the day', () => {
    expect(LEARN_DAYS).toBe(7);
    const context = world();
    learned(context, mark('s0', 'home'), LEARN_DAYS - 1);
    // A second mark on one of those days adds no day.
    context.accountWatch.mark(
      'u_Anna',
      minuteOf(NOON - DAY) + MINUTE,
      mark('s0', 'home'),
    );
    acts(context, NOON, mark('s1', 'a1', 'tablet'));
    acts(context, NOON + 1000, mark('s2', 'a2', 'tablet'));
    expect(context.accountWatch.cases()).toEqual([]);
    // Today's marks count only from tomorrow on.
    expect(context.accountWatch.daysBefore('u_Anna', NOON + DAY)).toBe(
      LEARN_DAYS,
    );
  });

  it('report nothing for a PC and a phone the account learned, but a device first seen today', () => {
    const context = world();
    learned(context, mark('s0', 'home', 'pc'));
    learned(context, mark('s9', 'mobile', 'phone'));
    acts(context, NOON, mark('s1', 'home', 'pc'));
    acts(context, NOON + 1000, mark('s2', 'mobile', 'phone'));
    expect(context.accountWatch.cases()).toEqual([]);
    acts(context, NOON + 2000, mark('s3', 'other', 'tablet'));
    expect(context.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
  });

  it('know a device seen on an earlier UTC day within the last 7 days, not before (owner, 2026-12-01)', () => {
    expect(KNOWN_DAYS).toBe(7);
    const context = world();
    // The learning days with the PC, then the tablet 8 days ago only.
    learned(context, mark('s0', 'home', 'pc'));
    context.accountWatch.mark(
      'u_Anna',
      minuteOf(NOON - 8 * DAY),
      mark('s0', 'home', 'tablet'),
    );
    acts(context, NOON, mark('s1', 'home', 'pc'));
    acts(context, NOON + 1000, mark('s2', 'far', 'tablet'));
    expect(context.accountWatch.cases()).toMatchObject([{ kind: 'sharing' }]);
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
    const context = world();
    learned(context, mark('s0', 'home'));
    acts(context, NOON, mark('s1', 'a1', 'tablet'));
    acts(context, NOON + MINUTE, mark('s2', 'a2', 'tablet'));
    expect(context.accountWatch.cases()).toEqual([]);
  });
});

describe('no automatic suspension (owner, 2026-12-01)', () => {
  it('reports a case for the admin and suspends nobody, ends no session', () => {
    const context = world();
    context.players.addSession('h1', 'u_Anna', NOON + DAY);
    const tokens = vi.spyOn(context.players, 'deleteLoginTokens');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {});
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {});
    for (const id of ['u_Anna', 'u_Bert'])
      expect(context.admin.suspension(id, NOON)).toBeUndefined();
    expect(context.players.sessionUser('h1', NOON)).not.toBeNull();
    expect(tokens).not.toHaveBeenCalled();
    expect(context.accountWatch.cases()).toMatchObject([{ times: 2 }]);
    expect(audits(context, 'accountCase')).toHaveLength(1);
    expect(audits(context, 'accountSuspend')).toEqual([]);
  });
});

describe('multiple accounts', () => {
  /** Anna and Bert acted from one address at <time>. */
  const oneAddress = (context: TestCtx, time = NOON): void => {
    acts(context, time, mark('s1', 'same'));
    acts(context, time, mark('s2', 'same'), 'Bert');
  };

  it('are kept as contacts for a transport, an attack, a missile attack, a deployment and a hold between two accounts, at the time they happen (owner, 2026-12-01)', () => {
    const context = world();
    setClock(context, NOON + 7);
    for (const mission of [
      'transport',
      'attack',
      'missile',
      'spy',
      'deploy',
      'hold',
    ])
      noteContact(context, 'u_Anna', 'u_Bert', mission);
    noteContact(context, 'u_Anna', 'u_Anna', 'attack');
    expect([...CONTACTS]).toEqual([
      'transport',
      'attack',
      'missile',
      'deploy',
      'hold',
    ]);
    oneAddress(context);
    expect(
      context.accountWatch
        .sharedContacts(0)
        .map(({ kind, moment }) => [kind, moment]),
    ).toEqual([
      ['attack', NOON + 7],
      ['deploy', NOON + 7],
      ['hold', NOON + 7],
      ['missile', NOON + 7],
      ['transport', NOON + 7],
    ]);
    const offline = world(0);
    noteContact(offline, 'u_Anna', 'u_Bert', 'attack');
    expect(offline.accountWatch.sharedContacts(0)).toEqual([]);
  });

  it('are reported by the sweep for one address and a transport, and suspend nobody', () => {
    const context = world();
    oneAddress(context);
    setClock(context, NOON + 2000);
    noteContact(context, 'u_Bert', 'u_Anna', 'transport');
    sweepWatch(context);
    expect(context.accountWatch.cases()).toMatchObject([
      {
        kind: 'multiple',
        members: ['u_Anna', 'u_Bert'],
        detail: {
          contacts: [
            { sender: 'u_Bert', kind: 'transport', moment: NOON + 2000 },
          ],
        },
      },
    ]);
    expect(context.admin.suspension('u_Anna', NOON)).toBeUndefined();
    expect(context.admin.suspension('u_Bert', NOON)).toBeUndefined();
    // A reported contact is not reported again.
    sweepWatch(context);
    expect(context.accountWatch.cases()).toMatchObject([{ times: 1 }]);
  });

  it('count a later contact of the pair in the open case', () => {
    const context = world();
    oneAddress(context);
    noteContact(context, 'u_Anna', 'u_Bert', 'attack');
    noteContact(context, 'u_Anna', 'u_Bert', 'missile');
    sweepWatch(context);
    expect(context.accountWatch.cases()).toMatchObject([{ kind: 'multiple' }]);
    noteContact(context, 'u_Bert', 'u_Anna', 'hold');
    sweepWatch(context);
    expect(context.accountWatch.cases()).toMatchObject([{ times: 2 }]);
    expect(context.admin.suspension('u_Bert', NOON)).toBeUndefined();
  });

  it('are found in either order: a contact first, the shared address later', () => {
    const context = world();
    noteContact(context, 'u_Anna', 'u_Bert', 'transport');
    sweepWatch(context);
    expect(context.accountWatch.cases()).toEqual([]);
    setClock(context, NOON + DAY);
    oneAddress(context, NOON + DAY);
    sweepWatch(context);
    expect(context.accountWatch.cases()).toHaveLength(1);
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
    paired.accountWatch.request('u_Bert', 'u_Anna', NOON);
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

    const offline = world();
    oneAddress(offline);
    noteContact(offline, 'u_Anna', 'u_Bert', 'attack');
    offline.admin.putSettings([[DETECT, 0]]);
    sweepWatch(offline);
    expect(offline.accountWatch.cases()).toEqual([]);
  });

  it('group the contacts by pair in either direction', () => {
    const contacts = [
      { sender: 'u_B', receiver: 'u_A', kind: 'attack', moment: 1 },
      { sender: 'u_A', receiver: 'u_B', kind: 'transport', moment: 2 },
      { sender: 'u_A', receiver: 'u_C', kind: 'attack', moment: 3 },
    ];
    expect(byPair(contacts)).toEqual([
      { members: ['u_A', 'u_B'], contacts: contacts.slice(0, 2) },
      { members: ['u_A', 'u_C'], contacts: [contacts[2]] },
    ]);
  });
});

describe('a case reported again (#574, review)', () => {
  it('continues a list, replaces another value, and keeps what the later report does not say', () => {
    const context = world();
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Anna', kind: 'attack', moment: 1 }],
      note: 'first',
      kept: true,
      list: 'text',
    });
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Bert', kind: 'attack', moment: 2 }],
      note: 'second',
      list: ['now', 'a list'],
    });
    expect(context.accountWatch.cases()[0]).toMatchObject({
      times: 2,
      detail: {
        contacts: [
          { sender: 'u_Anna', kind: 'attack', moment: 1 },
          { sender: 'u_Bert', kind: 'attack', moment: 2 },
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
      { sender: 'ab', receiver: 'c', kind: 'attack', moment: 1 },
      { sender: 'a', receiver: 'bc', kind: 'attack', moment: 2 },
    ];
    expect(byPair(contacts).map((pair) => pair.members)).toEqual([
      ['ab', 'c'],
      ['a', 'bc'],
    ]);
  });
});

describe('30 days', () => {
  it('after them the marks, contacts and refusals are gone, and the closed cases', () => {
    const context = world();
    acts(context, NOON, mark('s1', 'same'));
    noteContact(context, 'u_Anna', 'u_Bert', 'attack');
    context.accountWatch.request('u_Anna', 'u_Bert', NOON);
    context.accountWatch.refuse('u_Bert', 'u_Anna', NOON);
    reportCase(context, 'sharing', ['u_Anna'], {});
    reportCase(context, 'sharing', ['u_Bert'], {});
    context.accountWatch.close(context.accountWatch.cases()[1]!.id, NOON);
    // Kept to the minute: the mark is of the minute of NOON.
    setClock(context, minuteOf(NOON) + KEEP);
    sweepWatch(context);
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(
      1,
    );
    setClock(context, NOON + KEEP + MINUTE);
    sweepWatch(context);
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toEqual([]);
    expect(context.db.prepare('SELECT * FROM account_contacts').all()).toEqual(
      [],
    );
    expect(context.accountWatch.connection('u_Anna', 'u_Bert')).toBeUndefined();
    // The open case stays until the admin closes it.
    expect(context.accountWatch.cases().map((found) => found.members)).toEqual([
      ['u_Bert'],
    ]);
    expect(KEEP).toBe(30 * DAY);
  });
});

describe('the proxy warning', () => {
  it('stands for a day after it was last seen, and only warns: the marks stay', () => {
    const context = world();
    const notes: string[] = [];
    expect(proxyWarning(context)).toBeNull();
    acts(context, NOON, mark('s1', 'proxy'));
    expect(raiseWarning(context, 1, (text) => notes.push(text))).toBe(true);
    expect(context.accountWatch.marksAt('u_Anna', minuteOf(NOON))).toHaveLength(
      1,
    );
    expect(notes).toEqual([WARNINGS[1]]);
    expect(proxyWarning(context)).toEqual({
      code: 1,
      text: WARNINGS[1],
      moment: NOON,
    });
    setClock(context, NOON + 30_000);
    expect(raiseWarning(context, 1, (text) => notes.push(text))).toBe(false);
    expect(context.admin.setting(WARNING_AT)).toBe(NOON);
    setClock(context, NOON + MINUTE);
    expect(raiseWarning(context, 1, (text) => notes.push(text))).toBe(false);
    expect(context.admin.setting(WARNING_AT)).toBe(NOON + MINUTE);
    expect(notes).toHaveLength(1);
    setClock(context, NOON + MINUTE + WARNING_HOLD);
    expect(proxyWarning(context)).not.toBeNull();
    setClock(context, context.now() + 1);
    expect(proxyWarning(context)).toBeNull();
    expect(WARNING_HOLD).toBe(DAY);
  });

  it('changes its kind and notes it again, and ignores an unknown kind', () => {
    const context = world();
    const notes: string[] = [];
    raiseWarning(context, 1, (text) => notes.push(text));
    expect(raiseWarning(context, 3, (text) => notes.push(text))).toBe(true);
    expect(proxyWarning(context)?.code).toBe(3);
    expect(notes).toEqual([WARNINGS[1], WARNINGS[3]]);
    context.admin.putSettings([[WARNING, 9]]);
    expect(proxyWarning(context)).toBeNull();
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
    const context = world();
    expect(
      context.accountWatch.report('multiple', ['u_Bert', 'u_Anna'], NOON, {}),
    ).toBe(true);
    expect(
      context.accountWatch.report(
        'multiple',
        ['u_Anna', 'u_Bert'],
        NOON + 1,
        {},
      ),
    ).toBe(false);
    expect(context.accountWatch.cases()).toMatchObject([
      { members: ['u_Anna', 'u_Bert'], times: 2, last: NOON + 1 },
    ]);
  });

  it('appends the contacts of a later report to those of the open case, a closed case starts again (review of #574)', () => {
    const context = world();
    const first = { sender: 'u_Anna', kind: 'attack', moment: NOON };
    const second = { sender: 'u_Bert', kind: 'spy', moment: NOON + 5 };
    context.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON, {
      contacts: [first],
    });
    context.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON + 5, {
      contacts: [second],
    });
    expect(context.accountWatch.cases()).toMatchObject([
      { times: 2, detail: { contacts: [first, second] } },
    ]);
    // A detail that is no list is the latest one: the minute of sharing.
    context.accountWatch.report('sharing', ['u_Anna'], NOON, { minute: 1 });
    context.accountWatch.report('sharing', ['u_Anna'], NOON, { minute: 2 });
    expect(
      context.accountWatch.cases().find((entry) => entry.kind === 'sharing')
        ?.detail,
    ).toEqual({ minute: 2 });
    const [open] = context.accountWatch.cases();
    context.accountWatch.close(open!.id, NOON + 9);
    context.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON + 10, {
      contacts: [second],
    });
    expect(
      context.accountWatch
        .cases()
        .filter((entry) => entry.kind === 'multiple' && entry.closed === null)
        .map((entry) => entry.detail),
    ).toEqual([{ contacts: [second] }]);
  });

  it('asks, refuses, counts the open requests and ends a shared connection', () => {
    const context = world();
    expect(context.accountWatch.request('u_Bert', 'u_Anna', NOON)).toBe(true);
    expect(context.accountWatch.request('u_Anna', 'u_Bert', NOON)).toBe(false);
    expect(context.accountWatch.openAsks('u_Bert')).toBe(1);
    expect(context.accountWatch.openAsks('u_Anna')).toBe(0);
    expect(context.accountWatch.connection('u_Anna', 'u_Bert')).toMatchObject({
      lower: 'u_Anna',
      high: 'u_Bert',
      asker: 'u_Bert',
      refused: null,
    });
    context.accountWatch.refuse('u_Anna', 'u_Bert', NOON + 5);
    expect(context.accountWatch.openAsks('u_Bert')).toBe(0);
    expect(context.accountWatch.connectionsOf('u_Anna')).toEqual([]);
    expect(context.accountWatch.connection('u_Bert', 'u_Anna')?.refused).toBe(
      NOON + 5,
    );
    expect(context.accountWatch.finish('u_Bert', 'u_Anna')).toBe(true);
    expect(context.accountWatch.finish('u_Bert', 'u_Anna')).toBe(false);
  });
});

describe('a fleet that arrives (#540)', () => {
  /** Anna's transport to the planet of <owner>, sent as a player sends it and arrived. */
  function transportTo(context: TestCtx, owner: string): void {
    addPlanet(context, 'u_Anna', { g: 1, s: 1, p: 5, ships: { probe: 1 } });
    addPlanet(context, owner, { g: 1, s: 2, p: 6 });
    runAction(context, 'u_Anna', {
      type: 'send',
      mission: 'transport',
      ships: { probe: 1 },
      to: { g: 1, s: 2, p: 6 },
      cargo: {},
    });
    const [fleet] = context.fleets.all();
    if (!fleet) throw new Error('the fleet was not sent');
    setClock(context, fleet.arr);
    arrive(context, fleet);
  }

  it('at the planet of another account is a contact, at an own planet none', () => {
    const context = world();
    acts(context, NOON, mark('s1', 'same'));
    acts(context, NOON, mark('s2', 'same'), 'Bert');
    transportTo(context, 'u_Bert');
    expect(context.accountWatch.sharedContacts(0)).toMatchObject([
      {
        sender: 'u_Anna',
        receiver: 'u_Bert',
        kind: 'transport',
        moment: context.now(),
      },
    ]);
    const ownWorld = world();
    transportTo(ownWorld, 'u_Anna');
    expect(ownWorld.db.prepare('SELECT * FROM account_contacts').all()).toEqual(
      [],
    );
  });
});

describe('the deletion of an account (#540, owner, 2026-12-02, option 4)', () => {
  const GONE = '(gelöscht)';
  const audit = (context: TestCtx) =>
    (
      context.db
        .prepare(
          "SELECT target, detail FROM audit_events WHERE action = 'accountCase' ORDER BY id",
        )
        .all() as { target: string; detail: string }[]
    ).map((record) => ({
      target: record.target,
      detail: JSON.parse(record.detail),
    }));

  it('removes the id from an open case of two and closes it, the audit line too', () => {
    const context = world();
    const contact = { sender: 'u_Bert', kind: 'attack', moment: NOON };
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [contact],
    });
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    const [found] = context.accountWatch.cases();
    expect(found).toMatchObject({
      members: expect.arrayContaining(['u_Anna', GONE]),
      closed: expect.any(Number),
      detail: { contacts: [{ ...contact, sender: GONE }] },
    });
    expect(JSON.stringify(context.accountWatch.cases())).not.toContain(
      'u_Bert',
    );
    expect(JSON.stringify(audit(context))).not.toContain('u_Bert');
    expect(audit(context)).toHaveLength(1);
  });

  it('replaces the id in the members of the audit line and leaves the others', () => {
    const context = world();
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {});
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(audit(context)).toMatchObject([
      { detail: { members: ['u_Anna', GONE] } },
    ]);
  });

  it('leaves an audit line of a case without members as it was, and the other senders of a case', () => {
    const context = world();
    context.db
      .prepare(
        "INSERT INTO audit_events (time, actor, category, action, outcome, target, detail) VALUES (1, NULL, 'system', 'accountCase', 'ok', NULL, ?)",
      )
      .run(JSON.stringify({ note: 'u_Bert' }));
    const mine = { sender: 'u_Anna', kind: 'attack', moment: NOON };
    const theirs = { sender: 'u_Bert', kind: 'attack', moment: NOON };
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [mine, theirs, 5],
    });
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(audit(context)[0]).toMatchObject({ detail: { note: 'u_Bert' } });
    expect(context.accountWatch.cases()[0]?.detail).toEqual({
      contacts: [mine, { ...theirs, sender: GONE }, 5],
    });
  });

  it('turns the target of the audit line of a case into the mark, only when it is the account', () => {
    const context = world();
    addUser(context, 'Cleo');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {});
    reportCase(context, 'multiple', ['u_Bert', 'u_Cleo'], {});
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(audit(context).map((line) => line.target)).toEqual(['u_Anna', GONE]);
  });

  it('keeps the members in order and a case of another account open', () => {
    const context = world();
    addUser(context, 'Cleo');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    reportCase(context, 'sharing', ['u_Anna'], { minute: 1 });
    deleteAccount(context, context.players.get('u_Cleo')!, 'secret1');
    const byKind = Object.fromEntries(
      context.accountWatch.cases().map((entry) => [entry.kind, entry]),
    );
    expect(byKind.multiple).toMatchObject({
      members: [GONE, 'u_Anna', 'u_Bert'],
      closed: null,
    });
    expect(byKind.sharing).toMatchObject({ members: ['u_Anna'], closed: null });
  });

  it('keeps the earliest first and the latest last of two cases that become one', () => {
    const context = world();
    addUser(context, 'Cleo');
    addUser(context, 'Dora');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    const early = context.now();
    setClock(context, context.now() + 5_000);
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    setClock(context, context.now() + 5_000);
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    deleteAccount(context, context.players.get('u_Cleo')!, 'secret1');
    deleteAccount(context, context.players.get('u_Dora')!, 'secret1');
    const open = context.accountWatch
      .cases()
      .filter((entry) => entry.closed === null);
    expect(open).toMatchObject([
      { first: early, last: early + 10_000, times: 3 },
    ]);
  });

  it('removes the id from an open case of three and leaves it open', () => {
    const context = world();
    addUser(context, 'Cleo');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    deleteAccount(context, context.players.get('u_Cleo')!, 'secret1');
    const [found] = context.accountWatch.cases();
    expect(found?.closed).toBeNull();
    expect([...found!.members].sort()).toEqual([GONE, 'u_Anna', 'u_Bert']);
    expect(JSON.stringify(audit(context))).not.toContain('u_Cleo');
  });

  it('closes a case of sharing of the deleted account', () => {
    const context = world();
    reportCase(context, 'sharing', ['u_Bert'], { minute: 1 });
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(context.accountWatch.cases()).toMatchObject([
      { members: [GONE], closed: expect.any(Number) },
    ]);
  });

  it('merges two open cases that become the same', () => {
    const context = world();
    addUser(context, 'Cleo');
    addUser(context, 'Dora');
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Cleo'], {});
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert', 'u_Dora'], {});
    deleteAccount(context, context.players.get('u_Cleo')!, 'secret1');
    deleteAccount(context, context.players.get('u_Dora')!, 'secret1');
    const open = context.accountWatch
      .cases()
      .filter((entry) => entry.closed === null);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ times: 2 });
  });
});

describe('the review of #574 (second)', () => {
  const GONE = '(gelöscht)';
  const lines = (context: TestCtx, action: string) =>
    (
      context.db
        .prepare(
          'SELECT target, detail FROM audit_events WHERE action = ? ORDER BY id',
        )
        .all(action) as { target: string | null; detail: string }[]
    ).map((line) => ({ target: line.target, detail: JSON.parse(line.detail) }));

  it('rewrites the pair of a confirmed shared connection in its audit line when an account is deleted', () => {
    const context = world();
    addUser(context, 'Cleo');
    for (const pair of [
      ['u_Anna', 'u_Bert'],
      ['u_Anna', 'u_Cleo'],
    ])
      record(context, {
        category: 'admin.write',
        action: 'confirmSharedConnection',
        actor: 'u_Ada',
        detail: { pair },
      });
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(lines(context, 'confirmSharedConnection')).toMatchObject([
      { detail: { pair: ['u_Anna', GONE] } },
      { detail: { pair: ['u_Anna', 'u_Cleo'] } },
    ]);
    expect(
      JSON.stringify(
        context.db.prepare('SELECT detail FROM audit_events').all(),
      ),
    ).not.toContain('u_Bert');
  });

  it('keeps the contacts of a case once when the sweep failed between the report and the mark', () => {
    const context = world();
    acts(context, NOON, mark('s1', 'same'));
    acts(context, NOON, mark('s2', 'same'), 'Bert');
    setClock(context, NOON + 2000);
    noteContact(context, 'u_Bert', 'u_Anna', 'transport');
    const reported = context.accountWatch.reported.bind(context.accountWatch);
    let failing = true;
    vi.spyOn(context.accountWatch, 'reported').mockImplementation(
      (numbers, moment) => {
        if (failing) {
          failing = false;
          throw new Error('the database was busy');
        }
        reported(numbers, moment);
      },
    );
    expect(() => sweepWatch(context)).toThrow('the database was busy');
    // The report and the mark stand or fall together.
    expect(context.accountWatch.cases()).toEqual([]);
    sweepWatch(context);
    expect(context.accountWatch.cases()).toMatchObject([
      {
        times: 1,
        detail: {
          contacts: [
            { sender: 'u_Bert', kind: 'transport', moment: NOON + 2000 },
          ],
        },
      },
    ]);
  });

  it('adds a contact to the case once, however often a report brings it', () => {
    const context = world();
    const first = { sender: 'u_Anna', kind: 'attack', moment: NOON };
    const second = { sender: 'u_Bert', kind: 'spy', moment: NOON + 5 };
    const report = (contacts: object[]) =>
      context.accountWatch.report('multiple', ['u_Anna', 'u_Bert'], NOON, {
        contacts,
      });
    // Also twice in one report.
    report([first, first]);
    report([first, second]);
    report([second]);
    expect(context.accountWatch.cases()[0]?.detail).toEqual({
      contacts: [first, second],
    });
  });

  it('finds the audit lines of exactly this id: not a longer one, not another letter for the underscore, not another case', () => {
    const context = world();
    for (const members of [
      ['u_Anna', 'u_Bert'],
      ['uXAnn', 'u_Bert'],
      ['u_Anne', 'u_Bert'],
    ])
      record(context, {
        category: 'system',
        action: 'accountCase',
        target: members[0] ?? null,
        detail: { kind: 'multiple', members },
      });
    expect(context.accountWatch.caseLines('u_Ann')).toEqual([]);
    expect(context.accountWatch.caseLines('U_ANNA')).toEqual([]);
    expect(
      context.accountWatch.caseLines('u_Anna').map((line) => line.target),
    ).toEqual(['u_Anna']);
    expect(context.accountWatch.caseLines('u_Bert')).toHaveLength(3);
  });

  it('leaves a closed case as it is when an account is deleted: the owner decided for the open ones', () => {
    const context = world();
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {});
    const [found] = context.accountWatch.cases();
    context.accountWatch.close(found!.id, NOON);
    deleteAccount(context, context.players.get('u_Bert')!, 'secret1');
    expect(context.accountWatch.cases()).toMatchObject([
      { members: ['u_Anna', 'u_Bert'], closed: NOON },
    ]);
  });
});
