// The buddy list in the browser (#227): what each friend shows (name, guild
// tag, the planet on the Sternenkarte, online or offline; owner, 2026-11-16,
// D1), the requests, the mark on „Freunde“ and the action of each button.
import { describe, expect, it } from 'vitest';
import {
  FRIEND_END,
  buddyList,
  friendCall,
  friendsHint,
  friendsPage,
  homeLink,
  mainPlanetOf,
} from './friends.ts';
import type { GalaxyPlanet, GameState } from './types.ts';
import type { V } from '../views/common.ts';

const at = (owner: string, kind: 'planet' | 'moon', p: number) =>
  ({
    id: `${kind[0]}1_2_${p}`,
    kind,
    name: `${owner} ${kind}`,
    g: 1,
    s: 2,
    p,
    temp: 20,
    owner,
  }) as GalaxyPlanet;

// Bert's main planet is not his planet with the lowest coordinates, which
// stands first in the list of the Sternenkarte (#550).
const lowest = at('u_Bert', 'planet', 1);
const main = at('u_Bert', 'planet', 4);
const galaxy = [lowest, at('u_Bert', 'moon', 4), main];

function state(over: Partial<GameState> = {}): GameState {
  return {
    me: { id: 'u_Anna' },
    round: { guilds: 1 },
    players: {
      u_Anna: { name: 'Anna', points: 1 },
      u_Bert: { name: 'Bert', points: 2, mainPlanet: main.id },
      u_Cora: { name: 'Cora', points: 3 },
      u_Dora: { name: '<b>Dora</b>', points: 4 },
    },
    galaxy,
    guilds: {
      directory: [
        { id: 'g1', tag: 'ABC', members: [{ id: 'u_Eva' }, { id: 'u_Bert' }] },
        { id: 'g2', tag: 'XYZ', members: [{ id: 'u_Anna' }] },
      ],
    },
    friends: {
      list: [
        { id: 'u_Bert', online: true },
        { id: 'u_Cora', online: false },
      ],
      incoming: ['u_Dora'],
      outgoing: ['u_Cora'],
    },
    ...over,
  } as unknown as GameState;
}

describe('the buddy list', () => {
  it('shows each friend with name, guild tag, planet and online or offline', () => {
    expect(buddyList(state())).toEqual({
      list: [
        {
          id: 'u_Bert',
          name: 'Bert',
          tag: 'ABC',
          home: main,
          online: true,
        },
        { id: 'u_Cora', name: 'Cora', tag: null, home: null, online: false },
      ],
      incoming: [{ id: 'u_Dora', name: '<b>Dora</b>' }],
      outgoing: [{ id: 'u_Cora', name: 'Cora' }],
    });
  });

  it('shows no guild tag while guilds are off, though the state keeps them (#579)', () => {
    expect(buddyList(state({ guilds: null })).list[0]!.tag).toBeNull();
    const off = state({ round: { guilds: 0 } as GameState['round'] });
    expect(buddyList(off).list[0]!.tag).toBeNull();
    expect(buddyList(state()).list[0]!.tag).toBe('ABC');
  });

  it('is empty without the buddy list in the state', () => {
    expect(buddyList(state({ friends: undefined }))).toEqual({
      list: [],
      incoming: [],
      outgoing: [],
    });
  });

  it('takes an empty name for a player missing from the state', () => {
    const s = state();
    s.friends!.incoming = ['u_Gone'];
    expect(buddyList(s).incoming).toEqual([{ id: 'u_Gone', name: '' }]);
  });

  it('names the main planet the state gives, as the Highscore does, and no other (#550)', () => {
    const snapshot = state();
    expect(mainPlanetOf(snapshot, 'u_Bert')).toBe(main);
    // No id in the state, an id the list does not hold, a player not there.
    expect(mainPlanetOf(snapshot, 'u_Cora')).toBeNull();
    snapshot.players.u_Cora!.mainPlanet = 'p9_9_9';
    expect(mainPlanetOf(snapshot, 'u_Cora')).toBeNull();
    snapshot.players.u_Cora!.mainPlanet = null;
    expect(mainPlanetOf(snapshot, 'u_Cora')).toBeNull();
    expect(mainPlanetOf(snapshot, 'u_Gone')).toBeNull();
  });
});

describe('the page „Freunde“', () => {
  const page = (over: Partial<GameState> = {}) =>
    friendsPage({ s: state(over) } as V);

  it('shows the tag in brackets or a dash, the link to the planet and the status', () => {
    expect(page().rows).toEqual([
      {
        id: 'u_Bert',
        name: 'Bert',
        tag: '[ABC]',
        home: { name: 'u_Bert planet', g: 1, s: 2, at: '[1:2:4]' },
        online: true,
      },
      { id: 'u_Cora', name: 'Cora', tag: '-', home: null, online: false },
    ]);
  });

  it('carries the open requests both ways, names as they are', () => {
    expect(page().incoming).toEqual([{ id: 'u_Dora', name: '<b>Dora</b>' }]);
    expect(page().outgoing).toEqual([{ id: 'u_Cora', name: 'Cora' }]);
  });

  it('is empty without the buddy list in the state', () => {
    expect(page({ friends: undefined })).toEqual({
      rows: [],
      incoming: [],
      outgoing: [],
    });
  });

  it('has no link for a player without a planet', () => {
    expect(homeLink(null)).toBeNull();
    expect(homeLink(main!)).toEqual({
      name: 'u_Bert planet',
      g: 1,
      s: 2,
      at: '[1:2:4]',
    });
  });
});

describe('the mark on „Freunde“', () => {
  it('names open requests to the player only', () => {
    expect(friendsHint(state())).toBe('Offene Freundschaftsanfragen');
    const s = state();
    s.friends!.incoming = [];
    expect(friendsHint(s)).toBe('');
    expect(friendsHint(state({ friends: undefined }))).toBe('');
  });
});

describe('the buttons of the buddy list', () => {
  const yes = () => true;
  const no = () => false;

  it('requests by the typed name, trimmed, and sends nothing without one', () => {
    expect(friendCall({ op: 'request' }, ' Bert ', no)).toEqual([
      'requestFriend',
      { name: 'Bert' },
    ]);
    expect(friendCall({ op: 'request' }, '  ', yes)).toBeNull();
  });

  it('accepts, refuses and cancels a request of a player', () => {
    expect(friendCall({ op: 'accept', uid: 'u_B' }, '', no)).toEqual([
      'answerFriend',
      { uid: 'u_B', accept: true },
    ]);
    expect(friendCall({ op: 'refuse', uid: 'u_B' }, '', no)).toEqual([
      'answerFriend',
      { uid: 'u_B', accept: false },
    ]);
    expect(friendCall({ op: 'cancel', uid: 'u_B' }, '', no)).toEqual([
      'cancelFriend',
      { uid: 'u_B' },
    ]);
  });

  it('ends a friendship only after the question', () => {
    const asked: string[] = [];
    const ask = (answer: boolean) => (q: string) => {
      asked.push(q);
      return answer;
    };
    expect(friendCall({ op: 'remove', uid: 'u_B' }, '', ask(false))).toBe(null);
    expect(friendCall({ op: 'remove', uid: 'u_B' }, '', ask(true))).toEqual([
      'removeFriend',
      { uid: 'u_B' },
    ]);
    expect(asked).toEqual([FRIEND_END, FRIEND_END]);
    expect(FRIEND_END).toBe('Freundschaft beenden?');
  });

  it('does nothing for an unknown button', () => {
    expect(friendCall({ op: 'block', uid: 'u_B' }, 'x', yes)).toBeNull();
    expect(friendCall({}, 'x', yes)).toBeNull();
  });
});
