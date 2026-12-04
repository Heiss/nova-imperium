// The shared connections and the admin's view of the account watch (#540):
// asked, agreed, confirmed, ended; the cases with names; the audit entries of
// the admin's actions.
import { describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../audit.ts';
import { CONNECTION_ERROR, WARNINGS } from '../../core/account-watch-texts.ts';
import { reportCase, raiseWarning } from './account-watch.ts';
import { runAction } from './dispatch.ts';
import { addUser, testCtx, type TestCtx, setClock } from '../test-helpers.ts';
import { connectionsOf, watchView } from './shared-connections.ts';
import { stateFor } from './state.ts';

const NOON = Date.UTC(2026, 11, 1, 12, 0, 0);

function world(): TestCtx {
  const context = testCtx(NOON);
  addUser(context, 'Anna');
  addUser(context, 'Bert');
  addUser(context, 'Ada', { admin: true });
  return context;
}

/** The entry the app audits an admin action with; the handler fills in its detail. */
const audited = (action: string): AuditEntry => ({
  category: 'admin.write',
  action,
  actor: 'u_Ada',
});

const perform = (
  context: TestCtx,
  player: string,
  action: Record<string, unknown>,
) => runAction(context, `u_${player}`, action as never);

describe('a shared connection', () => {
  it('answers a name of 64 KB like an unknown player, without a query (#581)', () => {
    const context = world();
    const attempt = (name: string) => () =>
      perform(context, 'Anna', { type: 'askSharedConnection', name });
    expect(attempt('Nobody')).toThrow(CONNECTION_ERROR.unknown);
    const lookup = vi.spyOn(context.players, 'byName');
    expect(attempt('x'.repeat(65536))).toThrow(CONNECTION_ERROR.unknown);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('is asked by name, agreed by the other and confirmed by the admin', () => {
    const context = world();
    expect(
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'bert' }),
    ).toBe(
      'Gemeinsamer Anschluss mit Bert gemeldet. Bert muss ihn noch bestätigen.',
    );
    expect(connectionsOf(context, 'u_Anna')).toEqual([
      { userId: 'u_Bert', asker: true, agreed: false, confirmed: false },
    ]);
    expect(connectionsOf(context, 'u_Bert')).toEqual([
      { userId: 'u_Anna', asker: false, agreed: false, confirmed: false },
    ]);
    expect(() =>
      perform(context, 'Ada', {
        type: 'confirmSharedConnection',
        first: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow(CONNECTION_ERROR.notAgreed);
    expect(
      perform(context, 'Bert', {
        type: 'answerSharedConnection',
        userId: 'u_Anna',
        accept: true,
      }),
    ).toBe('Gemeinsamen Anschluss bestätigt. Die Spielleitung prüft ihn noch.');
    // The app audits the action with its entry; the handler names the pair.
    const event = audited('confirmSharedConnection');
    expect(
      runAction(
        context,
        'u_Ada',
        { type: 'confirmSharedConnection', first: 'u_Bert', other: 'u_Anna' },
        event,
      ),
    ).toBe('Gemeinsamer Anschluss von Bert und Anna bestätigt.');
    expect(event.detail).toEqual({ pair: ['u_Anna', 'u_Bert'] });
    expect(connectionsOf(context, 'u_Bert')).toEqual([
      { userId: 'u_Anna', asker: false, agreed: true, confirmed: true },
    ]);
  });

  it('is refused for an unknown player, oneself, twice, and answered only by the other', () => {
    const context = world();
    expect(() =>
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'Nobody' }),
    ).toThrow(CONNECTION_ERROR.unknown);
    expect(() =>
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.self);
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(() =>
      perform(context, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.exists);
    expect(() =>
      perform(context, 'Anna', {
        type: 'answerSharedConnection',
        userId: 'u_Bert',
        accept: true,
      }),
    ).toThrow(CONNECTION_ERROR.notAsked);
    expect(() =>
      perform(context, 'Anna', {
        type: 'endSharedConnection',
        userId: 'u_Ada',
      }),
    ).toThrow(CONNECTION_ERROR.none);
  });

  it('is refused by the other, or ended by either player', () => {
    const context = world();
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(
      perform(context, 'Bert', {
        type: 'answerSharedConnection',
        userId: 'u_Anna',
        accept: false,
      }),
    ).toBe('Gemeinsamen Anschluss abgelehnt.');
    expect(connectionsOf(context, 'u_Anna')).toEqual([]);
    // A day later Anna may ask again (the lock of a refusal).
    setClock(context, NOON + 86_400_000);
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    expect(
      perform(context, 'Bert', {
        type: 'endSharedConnection',
        userId: 'u_Anna',
      }),
    ).toBe('Gemeinsamer Anschluss beendet.');
    expect(connectionsOf(context, 'u_Bert')).toEqual([]);
  });

  it('is confirmed only by the admin, for players that exist', () => {
    const context = world();
    expect(() =>
      perform(context, 'Anna', {
        type: 'confirmSharedConnection',
        first: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow('Nur der Admin darf das.');
    expect(() =>
      perform(context, 'Ada', {
        type: 'confirmSharedConnection',
        first: 'u_Gone',
        other: 'u_Bert',
      }),
    ).toThrow(CONNECTION_ERROR.unknown);
  });
});

describe('a refused request and the open requests (#540, review)', () => {
  it('locks a new request of the refused asker for 24 hours, then lets it through', () => {
    const context = world();
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    perform(context, 'Bert', {
      type: 'answerSharedConnection',
      userId: 'u_Anna',
      accept: false,
    });
    expect(connectionsOf(context, 'u_Anna')).toEqual([]);
    expect(connectionsOf(context, 'u_Bert')).toEqual([]);
    expect(() =>
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' }),
    ).toThrow(CONNECTION_ERROR.refused);
    // The refused one may ask himself.
    setClock(context, NOON + 1);
    expect(
      perform(context, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toContain('Gemeinsamer Anschluss mit Anna gemeldet.');
    perform(context, 'Anna', {
      type: 'answerSharedConnection',
      userId: 'u_Bert',
      accept: false,
    });
    setClock(context, NOON + 1 + 86_400_000 - 1);
    expect(() =>
      perform(context, 'Bert', { type: 'askSharedConnection', name: 'Anna' }),
    ).toThrow(CONNECTION_ERROR.refused);
    setClock(context, context.now() + 1);
    perform(context, 'Bert', { type: 'askSharedConnection', name: 'Anna' });
    expect(connectionsOf(context, 'u_Bert')).toEqual([
      { userId: 'u_Anna', asker: true, agreed: false, confirmed: false },
    ]);
  });

  it('allows at most 5 open requests', () => {
    const context = world();
    for (const name of ['Carl', 'Dora', 'Emil', 'Fred', 'Gert', 'Hans'])
      addUser(context, name);
    for (const name of ['Carl', 'Dora', 'Emil', 'Fred', 'Gert'])
      perform(context, 'Anna', { type: 'askSharedConnection', name });
    expect(() =>
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'Hans' }),
    ).toThrow(CONNECTION_ERROR.tooMany);
    perform(context, 'Carl', {
      type: 'answerSharedConnection',
      userId: 'u_Anna',
      accept: true,
    });
    expect(
      perform(context, 'Anna', { type: 'askSharedConnection', name: 'Hans' }),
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
    const context = world();
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    perform(context, 'Bert', {
      type: 'answerSharedConnection',
      userId: 'u_Anna',
      accept: true,
    });
    expect(
      perform(context, 'Ada', {
        type: 'confirmSharedConnection',
        first: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toBe('Gemeinsamer Anschluss von Anna und Bert bestätigt.');
    expect(() =>
      perform(context, 'Ada', {
        type: 'confirmSharedConnection',
        first: 'u_Anna',
        other: 'u_Bert',
      }),
    ).toThrow('Dieser gemeinsame Anschluss ist bereits bestätigt.');
    reportCase(context, 'sharing', ['u_Anna'], {});
    expect(perform(context, 'Ada', { type: 'closeAccountCase', id: 1 })).toBe(
      'Fall erledigt.',
    );
  });
});

describe('the admin view of the account watch', () => {
  it('names the accounts of the cases and the pairs, the contacts by sender, and the warning', () => {
    const context = world();
    reportCase(context, 'multiple', ['u_Anna', 'u_Bert'], {
      contacts: [{ sender: 'u_Bert', kind: 'transport', moment: NOON - 5 }],
    });
    reportCase(context, 'sharing', ['u_Gone'], { minute: NOON });
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    perform(context, 'Bert', {
      type: 'answerSharedConnection',
      userId: 'u_Anna',
      accept: true,
    });
    raiseWarning(context, 2, () => {});
    const view = watchView(context);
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
        contacts: [{ sender: 'Bert', kind: 'transport', moment: NOON - 5 }],
        closed: null,
      },
    ]);
    expect(view.connections).toEqual([
      {
        first: { id: 'u_Anna', name: 'Anna' },
        other: { id: 'u_Bert', name: 'Bert' },
        agreed: NOON,
        confirmed: null,
      },
    ]);
    expect(view.warning).toEqual({ text: WARNINGS[2], moment: NOON });
  });

  it('reaches only the admin in the state; every player gets the own connections', () => {
    const context = world();
    perform(context, 'Anna', { type: 'askSharedConnection', name: 'Bert' });
    const anna = stateFor(
      context,
      context.players.get('u_Anna')!,
    ) as unknown as Record<string, unknown>;
    expect(anna.accountWatch).toBeNull();
    expect(anna.sharedConnections).toEqual([
      { userId: 'u_Bert', asker: true, agreed: false, confirmed: false },
    ]);
    const adaState = stateFor(
      context,
      context.players.get('u_Ada')!,
    ) as unknown as Record<string, unknown>;
    expect(adaState.accountWatch).toEqual({
      cases: [],
      connections: [],
      warning: null,
    });
  });

  it('closes a case once, audited', () => {
    const context = world();
    reportCase(context, 'sharing', ['u_Anna'], {});
    const event = audited('closeAccountCase');
    expect(
      runAction(context, 'u_Ada', { type: 'closeAccountCase', id: 1 }, event),
    ).toBe('Fall erledigt.');
    expect(event.detail).toEqual({ case: 1 });
    expect(watchView(context).cases[0]!.closed).toBe(NOON);
    expect(() =>
      perform(context, 'Ada', { type: 'closeAccountCase', id: 1 }),
    ).toThrow('Diesen offenen Fall gibt es nicht.');
    expect(() =>
      perform(context, 'Anna', { type: 'closeAccountCase', id: 1 }),
    ).toThrow('Nur der Admin darf das.');
  });
});
