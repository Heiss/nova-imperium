// The shared connections and the admin's view of the account watch (#540):
// asked, agreed, confirmed, ended; the cases with names; the audit entries of
// the admin's actions.
import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../audit.ts';
import { CONNECTION_ERROR, WARNINGS } from '../../core/account-watch-texts.ts';
import { reportCase, raiseWarning } from './account-watch.ts';
import { runAction } from './dispatch.ts';
import { addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { connectionsOf, watchView } from './shared-connections.ts';
import { stateFor } from './state.ts';

const NOON = Date.UTC(2026, 11, 1, 12, 0, 0);

function world(): TestCtx {
  const ctx = testCtx(NOON);
  addUser(ctx, 'Anna');
  addUser(ctx, 'Bert');
  addUser(ctx, 'Ada', { admin: true });
  return ctx;
}

/** The entry the app audits an admin action with; the handler fills in its detail. */
const audited = (action: string): AuditEntry => ({
  category: 'admin.write',
  action,
  actor: 'u_Ada',
});

const act = (ctx: TestCtx, who: string, action: Record<string, unknown>) =>
  runAction(ctx, `u_${who}`, action as never);

describe('a shared connection', () => {
  it('is asked by name, agreed by the other and confirmed by the admin', () => {
    const ctx = world();
    expect(
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'bert' }),
    ).toBe(
      'Gemeinsamer Anschluss mit Bert gemeldet. Bert muss ihn noch bestätigen.',
    );
    expect(connectionsOf(ctx, 'u_Anna')).toEqual([
      { uid: 'u_Bert', asker: true, agreed: false, confirmed: false },
    ]);
    expect(connectionsOf(ctx, 'u_Bert')).toEqual([
      { uid: 'u_Anna', asker: false, agreed: false, confirmed: false },
    ]);
    expect(() =>
      act(ctx, 'Ada', {
        type: 'confirmSharedConnection',
        one: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow(CONNECTION_ERROR.notAgreed);
    expect(
      act(ctx, 'Bert', {
        type: 'answerSharedConnection',
        uid: 'u_Anna',
        accept: true,
      }),
    ).toBe('Gemeinsamen Anschluss bestätigt. Die Spielleitung prüft ihn noch.');
    // The app audits the action with its entry; the handler names the pair.
    const event = audited('confirmSharedConnection');
    expect(
      runAction(
        ctx,
        'u_Ada',
        { type: 'confirmSharedConnection', one: 'u_Bert', other: 'u_Anna' },
        event,
      ),
    ).toBe('Gemeinsamer Anschluss von Bert und Anna bestätigt.');
    expect(event.detail).toEqual({ pair: ['u_Anna', 'u_Bert'] });
    expect(connectionsOf(ctx, 'u_Bert')).toEqual([
      { uid: 'u_Anna', asker: false, agreed: true, confirmed: true },
    ]);
  });

  it('is refused for an unknown player, oneself, twice, and answered only by the other', () => {
    const ctx = world();
    expect(() =>
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Nobody' }),
    ).toThrow(CONNECTION_ERROR.unknown);
    expect(() =>
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.self);
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(() =>
      act(ctx, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.exists);
    expect(() =>
      act(ctx, 'Anna', {
        type: 'answerSharedConnection',
        uid: 'u_Bert',
        accept: true,
      }),
    ).toThrow(CONNECTION_ERROR.notAsked);
    expect(() =>
      act(ctx, 'Anna', { type: 'endSharedConnection', uid: 'u_Ada' }),
    ).toThrow(CONNECTION_ERROR.none);
  });

  it('is refused by the other, or ended by either player', () => {
    const ctx = world();
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(
      act(ctx, 'Bert', {
        type: 'answerSharedConnection',
        uid: 'u_Anna',
        accept: false,
      }),
    ).toBe('Gemeinsamen Anschluss abgelehnt.');
    expect(connectionsOf(ctx, 'u_Anna')).toEqual([]);
    // A day later Anna may ask again (the lock of a refusal).
    ctx.clock.t = NOON + 86_400_000;
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(
      act(ctx, 'Bert', { type: 'endSharedConnection', uid: 'u_Anna' }),
    ).toBe('Gemeinsamer Anschluss beendet.');
    expect(connectionsOf(ctx, 'u_Bert')).toEqual([]);
  });

  it('is confirmed only by the admin, for players that exist', () => {
    const ctx = world();
    expect(() =>
      act(ctx, 'Anna', {
        type: 'confirmSharedConnection',
        one: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow('Nur der Admin darf das.');
    expect(() =>
      act(ctx, 'Ada', {
        type: 'confirmSharedConnection',
        one: 'u_Gone',
        other: 'u_Bert',
      }),
    ).toThrow(CONNECTION_ERROR.unknown);
  });
});

describe('a refused request and the open requests (#540, review)', () => {
  it('locks a new request of the refused asker for 24 hours, then lets it through', () => {
    const ctx = world();
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    act(ctx, 'Bert', {
      type: 'answerSharedConnection',
      uid: 'u_Anna',
      accept: false,
    });
    expect(connectionsOf(ctx, 'u_Anna')).toEqual([]);
    expect(connectionsOf(ctx, 'u_Bert')).toEqual([]);
    expect(() =>
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' }),
    ).toThrow(CONNECTION_ERROR.refused);
    // The refused one may ask himself.
    ctx.clock.t = NOON + 1;
    expect(
      act(ctx, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toContain('Gemeinsamer Anschluss mit Anna gemeldet.');
    act(ctx, 'Anna', {
      type: 'answerSharedConnection',
      uid: 'u_Bert',
      accept: false,
    });
    ctx.clock.t = NOON + 1 + 86_400_000 - 1;
    expect(() =>
      act(ctx, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.refused);
    ctx.clock.t += 1;
    act(ctx, 'Bert', { type: 'askSharedConnection', name: 'Anna' });
    expect(connectionsOf(ctx, 'u_Bert')).toEqual([
      { uid: 'u_Anna', asker: true, agreed: false, confirmed: false },
    ]);
  });

  it('allows at most 5 open requests', () => {
    const ctx = world();
    for (const name of ['Carl', 'Dora', 'Emil', 'Fred', 'Gert', 'Hans'])
      addUser(ctx, name);
    for (const name of ['Carl', 'Dora', 'Emil', 'Fred', 'Gert'])
      act(ctx, 'Anna', { type: 'askSharedConnection', name });
    expect(() =>
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Hans' }),
    ).toThrow(CONNECTION_ERROR.tooMany);
    act(ctx, 'Carl', {
      type: 'answerSharedConnection',
      uid: 'u_Anna',
      accept: true,
    });
    expect(
      act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Hans' }),
    ).toContain('Hans');
  });
});

describe('the words and the plain calls (#540)', () => {
  it('pin every refusal', () => {
    expect(CONNECTION_ERROR).toEqual({
      unknown: 'Spieler nicht gefunden.',
      self: 'Das bist du selbst.',
      exists:
        'Mit diesem Spieler ist bereits ein gemeinsamer Anschluss gemeldet.',
      none: 'Diesen gemeinsamen Anschluss gibt es nicht.',
      notAsked: 'Diese Anfrage gibt es nicht.',
      notAgreed:
        'Beide Spieler müssen den gemeinsamen Anschluss erst bestätigen.',
      confirmed: 'Dieser gemeinsame Anschluss ist bereits bestätigt.',
      refused:
        'Dieser Spieler hat deine Anfrage abgelehnt. Eine neue Anfrage ist erst nach 24 Stunden möglich.',
      tooMany:
        'Du hast schon 5 offene Anfragen. Warte, bis sie beantwortet sind.',
    });
  });

  it('confirm and close without an audit entry, and refuse a second confirmation', () => {
    const ctx = world();
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    act(ctx, 'Bert', {
      type: 'answerSharedConnection',
      uid: 'u_Anna',
      accept: true,
    });
    expect(
      act(ctx, 'Ada', {
        type: 'confirmSharedConnection',
        one: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toBe('Gemeinsamer Anschluss von Anna und Bert bestätigt.');
    expect(() =>
      act(ctx, 'Ada', {
        type: 'confirmSharedConnection',
        one: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow('Dieser gemeinsame Anschluss ist bereits bestätigt.');
    reportCase(ctx, 'sharing', ['u_Anna'], {});
    expect(act(ctx, 'Ada', { type: 'closeAccountCase', id: 1 })).toBe(
      'Fall erledigt.',
    );
  });
});

describe('the admin view of the account watch', () => {
  it('names the accounts of the cases and the pairs, the contacts by sender, and the warning', () => {
    const ctx = world();
    reportCase(ctx, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Bert', kind: 'transport', at: NOON - 5 }],
    });
    reportCase(ctx, 'sharing', ['u_Gone'], { minute: NOON });
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    act(ctx, 'Bert', {
      type: 'answerSharedConnection',
      uid: 'u_Anna',
      accept: true,
    });
    raiseWarning(ctx, 2, () => {});
    const view = watchView(ctx);
    expect(view.cases).toEqual([
      {
        id: 2,
        kind: 'sharing',
        members: [{ id: 'u_Gone', name: '(gelöscht)' }],
        first: NOON,
        last: NOON,
        times: 1,
        contacts: [],
        closed: null,
      },
      {
        id: 1,
        kind: 'multiple',
        members: [
          { id: 'u_Anna', name: 'Anna' },
          { id: 'u_Bert', name: 'Bert' },
        ],
        first: NOON,
        last: NOON,
        times: 1,
        contacts: [{ sender: 'Bert', kind: 'transport', at: NOON - 5 }],
        closed: null,
      },
    ]);
    expect(view.connections).toEqual([
      {
        one: { id: 'u_Anna', name: 'Anna' },
        other: { id: 'u_Bert', name: 'Bert' },
        agreed: NOON,
        confirmed: null,
      },
    ]);
    expect(view.warning).toEqual({ text: WARNINGS[2], at: NOON });
  });

  it('reaches only the admin in the state; every player gets the own connections', () => {
    const ctx = world();
    act(ctx, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    const anna = stateFor(ctx, ctx.players.get('u_Anna')!) as unknown as Record<
      string,
      unknown
    >;
    expect(anna.accountWatch).toBeNull();
    expect(anna.sharedConnections).toEqual([
      { uid: 'u_Bert', asker: true, agreed: false, confirmed: false },
    ]);
    const ada = stateFor(ctx, ctx.players.get('u_Ada')!) as unknown as Record<
      string,
      unknown
    >;
    expect(ada.accountWatch).toEqual({
      cases: [],
      connections: [],
      warning: null,
    });
  });

  it('closes a case once, audited', () => {
    const ctx = world();
    reportCase(ctx, 'sharing', ['u_Anna'], {});
    const event = audited('closeAccountCase');
    expect(
      runAction(ctx, 'u_Ada', { type: 'closeAccountCase', id: 1 }, event),
    ).toBe('Fall erledigt.');
    expect(event.detail).toEqual({ case: 1 });
    expect(watchView(ctx).cases[0]!.closed).toBe(NOON);
    expect(() => act(ctx, 'Ada', { type: 'closeAccountCase', id: 1 })).toThrow(
      'Diesen offenen Fall gibt es nicht.',
    );
    expect(() => act(ctx, 'Anna', { type: 'closeAccountCase', id: 1 })).toThrow(
      'Nur der Admin darf das.',
    );
  });
});
