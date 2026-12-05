// The scan of the Auspex-Sondenschiff in the fleet view (#747): what the answer
// of the server must hold, when „Scan“ is offered, and the rows of the panel.
import { describe, expect, it } from 'vitest';
import type { ClientFleet } from './types.ts';
import { canWatch } from '../../core/sonar-station.ts';
import { shipNote, watchOf, watchPanel } from './sonar-watch.ts';

const answer = {
  fleet: 'f1',
  place: 'p1_8_9',
  range: 3,
  probes: 40,
  tank: 80_000,
  flights: [
    {
      ships: { recycler: 2, colony: 1 },
      from: 'p1_9_3',
      to: 'p1_10_1',
      arr: 5_000,
    },
    {
      ships: { recycler: 3 },
      from: 'p1_9_3',
      to: 'p1_8_3',
      arr: 9_000,
      holds: true,
    },
  ],
};

const ship = (over: Partial<ClientFleet> = {}): ClientFleet =>
  ({
    id: 'f1',
    owner: 'u_Anna',
    mission: 'sonar',
    state: 'hold',
    ships: { sonarship: 1, probe: 50 },
    ...over,
  }) as ClientFleet;

describe('watchOf', () => {
  it('reads the watch of an answer and nothing else', () => {
    expect(watchOf({ watch: answer })).toEqual(answer);
    expect(watchOf(null)).toBeNull();
    expect(watchOf({})).toBeNull();
    expect(watchOf({ watch: { ...answer, probes: '40' } })).toBeNull();
    expect(watchOf({ watch: { ...answer, tank: undefined } })).toBeNull();
    expect(watchOf({ watch: { ...answer, range: null } })).toBeNull();
    expect(watchOf({ watch: { ...answer, fleet: 1 } })).toBeNull();
    expect(watchOf({ watch: { ...answer, place: 1 } })).toBeNull();
    expect(watchOf({ watch: { ...answer, flights: 'none' } })).toBeNull();
    expect(
      watchOf({ watch: { ...answer, flights: [{ ships: {}, from: 'a' }] } }),
    ).toBeNull();
  });
});

describe('watchOf, a flight of the answer', () => {
  const valid = {
    ships: { recycler: 1 },
    from: 'p1_9_3',
    to: 'p1_8_3',
    arr: 1,
  };
  const reads = (flight: unknown) =>
    watchOf({ watch: { ...answer, flights: [flight] } }) !== null;

  it('needs ships, origin, target and arrival of the right kinds', () => {
    expect(reads(valid)).toBe(true);
    expect(reads(null)).toBe(false);
    expect(reads('flight')).toBe(false);
    expect(reads({ ...valid, ships: 'none' })).toBe(false);
    expect(reads({ ...valid, ships: null })).toBe(false);
    expect(reads({ ...valid, from: 1 })).toBe(false);
    expect(reads({ ...valid, to: 1 })).toBe(false);
    expect(reads({ ...valid, arr: '1' })).toBe(false);
    for (const field of ['ships', 'from', 'to', 'arr'])
      expect(reads({ ...valid, [field]: undefined })).toBe(false);
  });

  it('is read together with the others, and one bad flight spoils the answer', () => {
    expect(
      watchOf({ watch: { ...answer, flights: [valid, valid] } }),
    ).not.toBeNull();
    expect(watchOf({ watch: { ...answer, flights: [valid, {}] } })).toBeNull();
    expect(watchOf({ watch: { ...answer, flights: [{}, valid] } })).toBeNull();
  });
});

describe('canWatch', () => {
  it('offers the scan to the owner of a Sondenschiff that stands', () => {
    expect(canWatch(ship(), 'u_Anna')).toBe(true);
    expect(canWatch(ship(), 'u_Bert')).toBe(false);
    expect(canWatch(ship({ state: 'out' }), 'u_Anna')).toBe(false);
    expect(canWatch(ship({ state: 'back' }), 'u_Anna')).toBe(false);
    expect(canWatch(ship({ mission: 'hold' }), 'u_Anna')).toBe(false);
  });
});

describe('watchPanel', () => {
  it('words the title, what is left and one row per flight', () => {
    const panel = watchPanel(watchOf({ watch: answer })!, 1_000);
    expect(panel.title).toBe(
      'Auspex-Sondenschiff bei [1:8:9]: Flüge im Bereich von 3 Systemen',
    );
    expect(panel.left).toBe('An Bord: 40 Spähschädel, 80.000 Promethium.');
    expect(panel.flights.map((line) => [line.from, line.to])).toEqual([
      ['[1:9:3]', '[1:10:1]'],
      ['[1:9:3]', 'hält bei [1:8:3]'],
    ]);
    expect(panel.flights[0]!.ships).toContain('2 ');
    expect(panel.flights[0]!.due.end).toBe(5_000);
  });
});

describe('shipNote', () => {
  const state = {
    sonarShips: [{ id: 'f1', owner: 'u_Anna', g: 1, s: 8, p: 9 }],
    players: { u_Anna: { name: 'Anna' } },
  } as unknown as Parameters<typeof shipNote>[0];
  const spot = { g: 1, s: 8, p: 9 };

  it('names the owner of the ship that stands at the position', () => {
    expect(shipNote(state, spot, '–')).toBe('Auspex-Sondenschiff von Anna');
    expect(shipNote(state, spot, 'gesperrt bis 12:00')).toBe(
      'gesperrt bis 12:00 · Auspex-Sondenschiff von Anna',
    );
  });

  it('leaves the note as it is at any other position, galaxy or system', () => {
    expect(shipNote(state, { ...spot, p: 1 }, '–')).toBe('–');
    expect(shipNote(state, { ...spot, s: 9 }, '–')).toBe('–');
    expect(shipNote(state, { ...spot, g: 2 }, '–')).toBe('–');
  });

  it('knows no ship in a state without the list, and an owner it cannot name', () => {
    expect(
      shipNote(
        { players: {} } as unknown as Parameters<typeof shipNote>[0],
        spot,
        '–',
      ),
    ).toBe('–');
    expect(shipNote({ ...state, players: {} }, spot, '–')).toBe(
      'Auspex-Sondenschiff von ?',
    );
  });
});
