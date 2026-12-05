// The Auspex-Sondenschiff on the server (#747, okf/features/auspex-probe-ship.md;
// owner, 2026-12-04): the launch loads probes and tank, a ship stands for its
// run time, the scan shows the flights of its range for free, the ship comes
// home with what it has left, and the switch of the round (off by default)
// sends it home and refuses the rest.
import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../../core/holding.ts';
import { SONAR_PROBES, SONAR_TANK, runHours } from '../../core/sonar.ts';
import { SONAR_ERROR, SONAR_OFF_REFUSAL } from '../../core/sonar-texts.ts';
import type { Fleet } from '../../core/types.ts';
import {
  addPlanet,
  addUser,
  loose,
  queuedPushes,
  setClock,
  subscribePush,
  testCtx,
} from '../test-helpers.ts';
import { tick } from './arrival.ts';
import { answerOf } from './actions.ts';
import { ACTIONS, runAction } from './dispatch.ts';
import { send } from './fleet-actions.ts';
import { recheckSonar, serverFeature, sonarAt, stationedAt } from './sonar.ts';
import { stateFor } from './state.ts';

/** What the scan answers as `data.watch`. */
interface Watch {
  flights: { arr: number; from: string }[];
  range: number;
  probes: number;
  tank: number;
  fleet: string;
}

const HOME = { g: 1, s: 5, p: 4 };
const FREE = { g: 1, s: 8, p: 9 };
const FREE_ID = 'p1_8_9';

/** Anna with the ship, 60 probes and Promethium at [1:5:4]; Bert at [1:9:3], two systems from the free position at [1:8:9]. */
function world(level = 2, enabled = true) {
  const game = testCtx();
  const anna = addUser(game, 'Anna', {
    research: { sonar: level, computer: 3 },
  });
  addUser(game, 'Bert');
  addUser(game, 'Cleo');
  const home = addPlanet(game, anna.id, {
    ...HOME,
    ships: { sonarship: 2, probe: 60, colony: 3 },
  });
  home.res.d = 500_000;
  game.planets.save(home);
  addPlanet(game, 'u_Bert', { g: 1, s: 9, p: 3 });
  addPlanet(game, 'u_Cleo', { g: 1, s: 30, p: 3 });
  if (enabled) game.admin.putSettings([['roundSonarOn', 1]]);
  return { game, anna };
}

const launch = (
  game: ReturnType<typeof world>['game'],
  anna: { id: string },
  over = {},
) =>
  send(
    game,
    game.players.get(anna.id)!,
    loose<'send'>({
      planet: 'p1_5_4',
      ships: { sonarship: 1 },
      to: FREE,
      mission: 'sonar',
      ...over,
    }),
  );

/** Another player's flight in range or out of it. */
const flight = (
  game: ReturnType<typeof world>['game'],
  over: Partial<Fleet>,
): Fleet => {
  const ship: Fleet = {
    id: `x${game.fleets.all().length}`,
    owner: 'u_Bert',
    from: 'p1_9_3',
    fromC: { g: 1, s: 9, p: 3 },
    to: 'p1_30_3',
    toC: { g: 1, s: 30, p: 3 },
    mission: 'attack',
    ships: { colony: 3 },
    cargo: { m: 9, c: 0, d: 0 },
    dep: 1,
    arr: 2_000_000_000,
    ret: 3_000_000_000,
    state: 'out',
    recalled: false,
    fuel: 1,
    ...over,
  };
  game.fleets.save(ship);
  return ship;
};

/** The ship that was launched, arrived at the position. */
function standing(level = 2) {
  const scene = world(level);
  launch(scene.game, scene.anna);
  const ship = scene.game.fleets
    .all()
    .find((entry) => entry.mission === 'sonar')!;
  setClock(scene.game, ship.arr);
  tick(scene.game);
  return { ...scene, id: ship.id };
}

describe('the launch of an Auspex-Sondenschiff', () => {
  it('takes the ship, 50 probes and 100,000 Promethium from the planet and stands for 25 + 25 · level hours', () => {
    const { game, anna } = world(2);
    launch(game, anna);
    const ship = game.fleets.all()[0]!;
    expect(ship).toMatchObject({
      mission: 'sonar',
      state: 'out',
      to: FREE_ID,
      ships: { sonarship: 1, probe: SONAR_PROBES },
      cargo: { m: 0, c: 0, d: SONAR_TANK },
      hold: runHours(2) * HOUR_MS,
    });
    expect(ship.ret).toBe(ship.arr + ship.hold! + (ship.arr - ship.dep));
    const home = game.planets.get('p1_5_4')!;
    expect(home.ships).toEqual({ sonarship: 1, probe: 10, colony: 3 });
    expect(home.res.d).toBe(500_000 - SONAR_TANK - ship.fuel);
  });

  it('refuses anything but exactly one ship, a level of 0, too few probes or Promethium, and a taken position', () => {
    const attempt = (
      over: object,
      setup?: (w: ReturnType<typeof world>) => void,
    ) => {
      const scene = world(2);
      setup?.(scene);
      return () => launch(scene.game, scene.anna, over);
    };
    expect(attempt({ ships: { sonarship: 2 } })).toThrow('genau einem');
    expect(attempt({ ships: { sonarship: 1, colony: 1 } })).toThrow(
      'genau einem',
    );
    const noResearch = world(0);
    expect(() => launch(noResearch.game, noResearch.anna)).toThrow(
      'Auspex-Sondierung 1',
    );
    expect(
      attempt({}, ({ game }) => {
        const home = game.planets.get('p1_5_4')!;
        home.ships.probe = 49;
        game.planets.save(home);
      }),
    ).toThrow('Spähschädel');
    expect(
      attempt({}, ({ game }) => {
        const home = game.planets.get('p1_5_4')!;
        home.res.d = SONAR_TANK;
        game.planets.save(home);
      }),
    ).toThrow('Promethium');
    const second = world(2);
    launch(second.game, second.anna);
    expect(() => launch(second.game, second.anna)).toThrow(
      'bereits ein Auspex-Sondenschiff',
    );
    expect(second.game.planets.get('p1_5_4')!.ships.sonarship).toBe(1);
  });

  it('is refused while the switch is off, the default, with the words of the round', () => {
    const { game, anna } = world(2, false);
    expect(() => launch(game, anna)).toThrow(SONAR_OFF_REFUSAL);
    expect(game.fleets.all()).toEqual([]);
  });
});

describe('the arrival and the stay', () => {
  it('stands at the position in the state hold and sends a second arrival home', () => {
    const { game, id } = standing();
    expect(game.fleets.get(id)).toMatchObject({ state: 'hold' });
    const late = flight(game, {
      id: 'late',
      owner: 'u_Anna',
      mission: 'sonar',
      to: FREE_ID,
      toC: FREE,
      state: 'out',
      arr: game.now() + 10,
      hold: HOUR_MS,
      ships: { sonarship: 1 },
      cargo: { m: 0, c: 0, d: 0 },
    });
    setClock(game, late.arr);
    tick(game);
    expect(game.fleets.get('late')!.state).toBe('back');
    expect(game.fleets.get(id)!.state).toBe('hold');
  });

  it('comes home at the end of its run time with no probes and no Promethium left', () => {
    const { game, id } = standing(1);
    const ship = game.fleets.get(id)!;
    setClock(game, ship.arr + runHours(1) * HOUR_MS);
    tick(game);
    const back = game.fleets.get(id)!;
    expect(back.state).toBe('back');
    expect(back.ships).toEqual({ sonarship: 1 });
    expect(back.cargo.d).toBe(0);
  });

  it('comes home when recalled with the probes and the Promethium it has not used', () => {
    const { game, anna, id } = standing(1);
    const ship = game.fleets.get(id)!;
    // 10 hours of 50 at level 1: 10 probes lost, 20,000 Promethium used.
    setClock(game, ship.arr + 10 * HOUR_MS);
    runAction(game, anna.id, { type: 'recall', id });
    const back = game.fleets.get(id)!;
    expect(back.state).toBe('back');
    expect(back.ships).toEqual({ sonarship: 1, probe: 40 });
    expect(back.cargo.d).toBe(80_000);
    expect(back.ret).toBe(game.now() + (ship.arr - ship.dep));
  });
});

describe('the scan (sonarScan)', () => {
  it('shows the flights of the other players in range, by arrival, and nothing of the own or of far ones', () => {
    const { game, anna, id } = standing(2);
    // Level 2: ±3 systems around system 8: 5 to 11.
    const inRange = flight(game, { id: 'near', arr: game.now() + 5000 });
    flight(game, {
      id: 'sooner',
      arr: game.now() + 1000,
      from: 'p1_30_3',
      fromC: { g: 1, s: 30, p: 3 },
      to: 'p1_10_1',
      toC: { g: 1, s: 10, p: 1 },
    });
    flight(game, {
      id: 'far',
      from: 'p1_30_3',
      fromC: { g: 1, s: 30, p: 3 },
      to: 'p1_40_3',
      toC: { g: 1, s: 40, p: 3 },
      owner: 'u_Cleo',
    });
    flight(game, {
      id: 'other galaxy',
      from: 'p2_8_3',
      fromC: { g: 2, s: 8, p: 3 },
      to: 'p2_9_3',
      toC: { g: 2, s: 9, p: 3 },
    });
    flight(game, {
      id: 'mine',
      owner: 'u_Anna',
      from: 'p1_9_3',
      fromC: { g: 1, s: 9, p: 3 },
    });
    const watch = (
      answerOf(
        ACTIONS.sonarScan!(game, game.players.get(anna.id)!, { fleet: id }),
      ).data as unknown as { watch: Watch }
    ).watch;
    expect(watch.range).toBe(3);
    expect(watch.fleet).toBe(id);
    expect(watch.flights.map((entry) => entry.arr)).toEqual([
      game.now() + 1000,
      game.now() + 5000,
    ]);
    expect(inRange.id).toBe('near');
    expect(watch.probes).toBe(SONAR_PROBES);
    expect(watch.tank).toBe(SONAR_TANK);
    // Nothing is charged and nobody is told.
    expect(game.planets.get('p1_5_4')!.res.d).toBeGreaterThan(0);
    expect(game.reports.ofPlayer('u_Bert')).toEqual([]);
  });

  it('shows what the ship has left after some hours, and is refused for a ship that is not standing, not mine, or spent', () => {
    const { game, anna, id } = standing(1);
    const ship = game.fleets.get(id)!;
    setClock(game, ship.arr + 25 * HOUR_MS);
    const left = (
      answerOf(
        ACTIONS.sonarScan!(game, game.players.get(anna.id)!, { fleet: id }),
      ).data as unknown as { watch: Watch }
    ).watch;
    expect(left).toMatchObject({ probes: 25, tank: 50_000 });
    expect(() =>
      ACTIONS.sonarScan!(game, game.players.get('u_Bert')!, { fleet: id }),
    ).toThrow('steht nicht');
    expect(() =>
      ACTIONS.sonarScan!(game, game.players.get(anna.id)!, { fleet: 'nope' }),
    ).toThrow('steht nicht');
    setClock(game, ship.arr + 50 * HOUR_MS);
    expect(() =>
      ACTIONS.sonarScan!(game, game.players.get(anna.id)!, { fleet: id }),
    ).toThrow('keine Spähschädel');
  });

  it('is refused while the switch is off', () => {
    const { game, anna, id } = standing(1);
    game.admin.putSettings([['roundSonarOn', 0]]);
    expect(() =>
      runAction(game, anna.id, { type: 'sonarScan', fleet: id }),
    ).toThrow(SONAR_OFF_REFUSAL);
  });
});

describe('switching the Auspex-Sondenschiff off during the round', () => {
  it('sends every ship home at once, standing or on its way, with what it has left, and tells the owner', () => {
    const { game, id } = standing(1);
    const ship = game.fleets.get(id)!;
    setClock(game, ship.arr + 10 * HOUR_MS);
    game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(game);
    const back = game.fleets.get(id)!;
    expect(back).toMatchObject({
      state: 'back',
      ships: { sonarship: 1, probe: 40 },
      cargo: { d: 80_000 },
    });
    expect(
      game.reports.ofPlayer('u_Anna').map((report) => report.title),
    ).toContain('Auspex-Sondenschiff [1:8:9] kehrt zurück');
    // Nothing runs again for a ship that is already on its way home.
    const told = game.reports.ofPlayer('u_Anna').length;
    recheckSonar(game);
    expect(game.reports.ofPlayer('u_Anna')).toHaveLength(told);
  });

  it('turns a ship on its way back, and does nothing while the switch is on', () => {
    const { game, anna } = world(1);
    launch(game, anna);
    recheckSonar(game);
    expect(game.fleets.all()[0]!.state).toBe('out');
    game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(game);
    expect(game.fleets.all()[0]!).toMatchObject({
      state: 'back',
      recalled: true,
    });
  });
});

describe('an overheard battle (#775)', () => {
  /** Cleo attacks Bert's planet at [1:9:3], two systems from the ship, at the given time. */
  const raid = (
    game: ReturnType<typeof world>['game'],
    over: Partial<Fleet> = {},
  ) => {
    flight(game, {
      id: 'raid',
      owner: 'u_Cleo',
      from: 'p1_30_3',
      fromC: { g: 1, s: 30, p: 3 },
      to: 'p1_9_3',
      toC: { g: 1, s: 9, p: 3 },
      ships: { sonarship: 5 },
      cargo: { m: 0, c: 0, d: 0 },
      arr: game.now() + 5000,
      ...over,
    });
    setClock(game, game.now() + 6000);
    tick(game);
  };
  const titles = (game: ReturnType<typeof world>['game'], owner: string) =>
    game.reports
      .ofPlayer(owner)
      .map((report) => report.title)
      .filter((title) => title.startsWith('Abgehört'));

  it('tells the owner of a standing ship in range a shortened report, once, without the loot', () => {
    const { game } = standing(2);
    raid(game);
    const heard = game.reports
      .ofPlayer('u_Anna')
      .filter((report) => report.title.startsWith('Abgehört'));
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({
      type: 'info',
      title: 'Abgehört: Schlacht bei [1:9:3]',
    });
    // No names of players (a report that names one needs the backfill of #578) and no loot.
    expect(JSON.stringify(heard[0])).not.toMatch(/Cleo|Bert|loot/);
    // The text names the rounds, the result of the attacker and the ships of both sides.
    expect(heard[0]).toMatchObject({
      text: expect.stringMatching(
        /eine Schlacht über \d+ Runden, aus Sicht des Angreifers (gewonnen|verloren|unentschieden)\. Der Angreifer setzte 5 Schiffe ein, der Verteidiger \d+\./,
      ),
    });
    expect(titles(game, 'u_Bert')).toEqual([]);
    expect(titles(game, 'u_Cleo')).toEqual([]);
  });

  it('pushes the report to its owner like a fleet message', () => {
    const { game } = standing(2);
    subscribePush(game, 'u_Anna');
    raid(game);
    expect(queuedPushes(game)).toContainEqual({
      user: 'u_Anna',
      kind: 'messages',
      topic: 'fleet',
    });
  });

  it('is not heard by a ship on its way, by a spent one, or by any other fleet that holds in range', () => {
    const scene = standing(2);
    const ship = scene.game.fleets.get(scene.id)!;
    // Still on its way when the battle happens.
    scene.game.fleets.save({
      ...ship,
      state: 'out',
      arr: ship.arr + 10 * HOUR_MS,
    });
    raid(scene.game);
    expect(titles(scene.game, 'u_Anna')).toEqual([]);

    const other = standing(2);
    addUser(other.game, 'Dana');
    // A fleet of another mission that holds in range is no Sondenschiff; the ship of Anna is not standing.
    other.game.fleets.save({
      ...other.game.fleets.get(other.id)!,
      id: 'guard',
      owner: 'u_Dana',
      mission: 'hold',
    });
    other.game.fleets.save({
      ...other.game.fleets.get(other.id)!,
      state: 'out',
      arr: other.game.now() + 10 * HOUR_MS,
    });
    raid(other.game);
    expect(titles(other.game, 'u_Dana')).toEqual([]);

    const spent = standing(1);
    setClock(
      spent.game,
      spent.game.fleets.get(spent.id)!.arr + runHours(1) * HOUR_MS - 1000,
    );
    raid(spent.game);
    expect(titles(spent.game, 'u_Anna')).toEqual([]);
  });

  it('tells nothing for a battle out of range, to a fighter, or while the switch is off', () => {
    const distant = standing(2);
    raid(distant.game, { to: 'p1_30_3', toC: { g: 1, s: 30, p: 3 } });
    expect(titles(distant.game, 'u_Anna')).toEqual([]);

    const fighter = standing(2);
    addPlanet(fighter.game, 'u_Anna', { g: 1, s: 9, p: 7 });
    raid(fighter.game, {
      to: 'p1_9_7',
      toC: { g: 1, s: 9, p: 7 },
    });
    expect(titles(fighter.game, 'u_Anna')).toEqual([]);

    const closed = standing(2);
    closed.game.admin.putSettings([['roundSonarOn', 0]]);
    raid(closed.game);
    expect(titles(closed.game, 'u_Anna')).toEqual([]);
  });
});

describe('the standing ships in the state (#782)', () => {
  const seen = (game: ReturnType<typeof world>['game'], owner: string) =>
    (
      stateFor(game, game.players.get(owner)!) as {
        sonarShips: {
          id: string;
          owner: string;
          g: number;
          s: number;
          p: number;
        }[];
      }
    ).sonarShips;

  it('shows a ship that stands to its owner and to a player with the Auspex-Kartographie, at its position and with nothing else', () => {
    const { game, id } = standing(2);
    addUser(game, 'Dana', { research: { carto: 1 } });
    const ship = { id, owner: 'u_Anna', ...FREE };
    expect(seen(game, 'u_Anna')).toEqual([ship]);
    expect(seen(game, 'u_Dana')).toEqual([ship]);
  });

  it('shows it to no other player', () => {
    const { game } = standing(2);
    expect(seen(game, 'u_Bert')).toEqual([]);
  });

  it('shows no ship on its way and none after it flew home', () => {
    const { game, anna } = world(2);
    addUser(game, 'Dana', { research: { carto: 1 } });
    launch(game, anna);
    expect(seen(game, 'u_Dana')).toEqual([]);
    expect(seen(game, 'u_Anna')).toEqual([]);
    const ship = game.fleets.all().find((entry) => entry.mission === 'sonar')!;
    setClock(game, ship.arr);
    tick(game);
    expect(seen(game, 'u_Dana')).toHaveLength(1);
    game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(game);
    expect(seen(game, 'u_Dana')).toEqual([]);
  });
});

describe('the ships at a position (sonarAt, stationedAt)', () => {
  it('finds a ship that stands besides the one named, and no other fleet', () => {
    const { game, id } = standing(2);
    expect(sonarAt(game, FREE_ID)?.id).toBe(id);
    expect(sonarAt(game, FREE_ID, id)).toBeUndefined();
    expect(sonarAt(game, FREE_ID, 'other')?.id).toBe(id);
    expect(stationedAt(game, FREE_ID, id)).toBe(false);
    expect(stationedAt(game, FREE_ID, 'other')).toBe(true);
    expect(stationedAt(game, 'p1_9_9', 'other')).toBe(false);
  });

  it('does not count a ship that is only on its way, or a fleet of another mission, as stationed', () => {
    const { game, anna } = world(2);
    launch(game, anna);
    const sent = game.fleets.all()[0]!.id;
    expect(sonarAt(game, FREE_ID)).toBeDefined();
    expect(stationedAt(game, FREE_ID, 'other')).toBe(false);
    flight(game, { id: 'guest', to: FREE_ID, toC: FREE, state: 'hold' });
    expect(stationedAt(game, FREE_ID, 'other')).toBe(false);
    expect(sonarAt(game, FREE_ID, sent)).toBeUndefined();
  });
});

describe('the scan, its refusals and its audit entry', () => {
  it('refuses a ship that is on its way, and writes what it saw into the entry', () => {
    const { game, anna, id } = standing(2);
    const scanOf = serverFeature.actions.sonarScan;
    const entry = { detail: undefined } as unknown as Parameters<
      typeof scanOf
    >[3];
    scanOf(game, game.players.get(anna.id)!, { fleet: id }, entry);
    expect(entry!.detail).toEqual({ fleet: id, target: FREE_ID, flights: 0 });

    const ship = game.fleets.get(id)!;
    game.fleets.save({ ...ship, state: 'out' });
    expect(() =>
      scanOf(game, game.players.get(anna.id)!, { fleet: id }),
    ).toThrow(SONAR_ERROR.gone);
  });
});

describe('the way home after the switch went off', () => {
  it('lets a standing ship fly back as long as its way out took, and one on its way as long as it flew', () => {
    const standingShip = standing(1);
    const ship = standingShip.game.fleets.get(standingShip.id)!;
    const moment = ship.arr + HOUR_MS;
    setClock(standingShip.game, moment);
    standingShip.game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(standingShip.game);
    expect(standingShip.game.fleets.get(standingShip.id)!.ret).toBe(
      moment + (ship.arr - ship.dep),
    );

    const onWay = world(1);
    launch(onWay.game, onWay.anna);
    const flying = onWay.game.fleets.all()[0]!;
    const later = flying.dep + 1000;
    setClock(onWay.game, later);
    onWay.game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(onWay.game);
    expect(onWay.game.fleets.get(flying.id)!.ret).toBe(
      later + (later - flying.dep),
    );
  });

  it('pushes the report like a fleet message', () => {
    const { game } = standing(1);
    subscribePush(game, 'u_Anna');
    game.admin.putSettings([['roundSonarOn', 0]]);
    recheckSonar(game);
    expect(queuedPushes(game)).toContainEqual({
      user: 'u_Anna',
      kind: 'messages',
      topic: 'fleet',
    });
  });
});

describe('the part of the state', () => {
  it('names its key', () => {
    expect(serverFeature.state.keys).toEqual(['sonarShips']);
  });

  it('shows a ship to its owner whatever the research, and to nobody else without it', () => {
    const { game } = standing(2);
    expect(
      Object.keys(
        serverFeature.state.build(game, game.players.get('u_Anna')!, {
          fleets: game.fleets.all(),
        } as never),
      ),
    ).toEqual(['sonarShips']);
  });
});
