// The tab „Mehrfachkonten“ and the box „Gemeinsamer Internetanschluss“
// (#540), rendered: the warning, the cases with their accounts and contacts,
// the buttons of an open case and of a pair the admin has not confirmed yet.
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { AccountWatchView } from '../../core/state/shared-connections.ts';
import AdminAccounts from './AdminAccounts.svelte';
import SharedConnectionBox from './options/SharedConnectionBox.svelte';

const NOON = Date.UTC(2026, 11, 1, 12, 0, 0);

const watch: AccountWatchView = {
  cases: [
    {
      id: 2,
      kind: 'multiple',
      members: [
        { id: 'u_Anna', name: 'Anna' },
        { id: 'u_Bert', name: 'Bert' },
      ],
      first: NOON,
      last: NOON,
      times: 3,
      contacts: [{ sender: 'Bert', kind: 'transport', moment: NOON }],
      closed: null,
    },
    {
      id: 1,
      kind: 'sharing',
      members: [{ id: 'u_Carl', name: 'Carl' }],
      first: NOON,
      last: NOON,
      times: 1,
      contacts: [],
      closed: NOON,
    },
  ],
  connections: [
    {
      first: { id: 'u_Anna', name: 'Anna' },
      other: { id: 'u_Bert', name: 'Bert' },
      agreed: NOON,
      confirmed: null,
    },
  ],
  warning: {
    text: 'Fast alle Anfragen eines Tages kamen von einer einzigen Adresse.',
    moment: NOON,
  },
};

describe('the tab „Mehrfachkonten“ (#540)', () => {
  it('shows the warning, the cases and the pairs with their buttons', () => {
    const html = render(AdminAccounts, { props: { watch } }).body;
    expect(html).toContain(
      'Fast alle Anfragen eines Tages kamen von einer einzigen Adresse.',
    );
    expect(html).toContain('Die Erkennung läuft weiter');
    expect(html).toContain('<b>Mehrfachkonten</b>');
    expect(html).toContain('Anna, Bert');
    expect(html).toContain('3-mal');
    expect(html).toContain('Versorgungsflug von Bert am');
    expect(html).toContain('<b>Geteiltes Konto</b>');
    expect(html).toContain('· erledigt');
    expect(html.match(/data-act="closeAccountCase"/g)).toHaveLength(1);
    expect(html).toContain('data-id="2"');
    expect(html).toContain('data-act="confirmSharedConnection"');
    expect(html).toContain('data-first="u_Anna"');
  });

  it('says so when there is nothing, and shows no warning without one', () => {
    const html = render(AdminAccounts, {
      props: { watch: { cases: [], connections: [], warning: null } },
    }).body;
    expect(html).toContain('Keine Verdachtsfälle.');
    expect(html).toContain('Keine gemeldeten Anschlüsse.');
    expect(html).not.toContain('account_watch_warning');
    expect(render(AdminAccounts, { props: { watch: null } }).body).toContain(
      'Keine Verdachtsfälle.',
    );
  });
});

describe('the box „Gemeinsamer Internetanschluss“ (#540)', () => {
  it('offers „Bestätigen“ and „Ablehnen“ for a request, „Beenden“ otherwise, and „Melden“', () => {
    const html = render(SharedConnectionBox, {
      props: {
        section: 'account',
        page: {
          connections: [
            {
              userId: 'u_Bert',
              name: 'Bert',
              status: 'bittet um deine Bestätigung',
              asked: true,
            },
            {
              userId: 'u_Zora',
              name: 'Zora',
              status: 'bestätigt',
              asked: false,
            },
          ],
        },
      },
    }).body;
    expect(html).toContain('Bert: bittet um deine Bestätigung');
    expect(html.match(/data-act="answerSharedConnection"/g)).toHaveLength(2);
    expect(html.match(/data-act="endSharedConnection"/g)).toHaveLength(1);
    expect(html).toContain('data-act="askSharedConnection"');
    const empty = render(SharedConnectionBox, {
      props: { section: 'account', page: { connections: [] } },
    }).body;
    expect(empty).not.toContain('shared_connections');
  });
});
