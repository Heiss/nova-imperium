// „Optionen“, the data of the box „Gemeinsamer Internetanschluss“ (#540).
import { describe, expect, it } from 'vitest';
import { sharedConnectionPart, statusOf } from './shared-connections.ts';

const link = (over: Partial<Parameters<typeof statusOf>[0]> = {}) => ({
  userId: 'u_Bert',
  asker: false,
  agreed: false,
  confirmed: false,
  ...over,
});

describe('where a shared connection stands', () => {
  it('is named from both sides', () => {
    expect(statusOf(link({ asker: true }))).toBe(
      'wartet auf die Bestätigung des anderen Spielers',
    );
    expect(statusOf(link())).toBe('bittet um deine Bestätigung');
    expect(statusOf(link({ agreed: true }))).toBe(
      'wartet auf die Spielleitung',
    );
    expect(statusOf(link({ agreed: true, confirmed: true }))).toBe('bestätigt');
  });
});

describe('the box', () => {
  it('lists the connections by name, with the answer buttons only for an open request to the player', () => {
    const state = {
      sharedConnections: [
        link({ userId: 'u_Zora', asker: true }),
        link({ userId: 'u_Bert' }),
        link({ userId: 'u_Anna', agreed: true }),
        link({ userId: 'u_Gone' }),
      ],
      players: {
        u_Zora: { name: 'Zora' },
        u_Bert: { name: 'Bert' },
        u_Anna: { name: 'Anna' },
      },
    };
    expect(sharedConnectionPart({ ['s']: state } as never).connections).toEqual(
      [
        {
          userId: 'u_Gone',
          name: '',
          status: 'bittet um deine Bestätigung',
          asked: true,
        },
        {
          userId: 'u_Anna',
          name: 'Anna',
          status: 'wartet auf die Spielleitung',
          asked: false,
        },
        {
          userId: 'u_Bert',
          name: 'Bert',
          status: 'bittet um deine Bestätigung',
          asked: true,
        },
        {
          userId: 'u_Zora',
          name: 'Zora',
          status: 'wartet auf die Bestätigung des anderen Spielers',
          asked: false,
        },
      ],
    );
    expect(
      sharedConnectionPart({ ['s']: { players: {} } } as never).connections,
    ).toEqual([]);
  });
});
