// A read never writes (D3 of #480, owner, 2026-11-28): `GET /api/state` no
// longer stores the progress of the achievements or the day of the streak.
// What the player sees stays the same: the progress shown is the higher of the
// stored and the present values, the streak counts today as `recordDay` would,
// and the writers are the actions (at their start), the claims, a login and
// the battles and missiles that lower the main planet. The old behaviour is
// written here as a model (`Legacy`: a look records), and the two are compared
// over sequences of requests, actions, ticks and days.
//
// No name shorter than four characters (the ratchet of #546 lets a new file
// have none): the keys of the game's own objects are built from strings.
import { describe, expect, it } from 'vitest';
import { rewardDayOf } from '../../core/daily-reward.ts';
import { settle, settleR } from '../../core/settle.ts';
import { sessionUser, startSession } from '../auth.ts';
import { addPlanet, addUser, testConfig, testCtx } from '../test-helpers.ts';
import { achievementState, keepPeak, recordVisitDay } from './achievements.ts';
import { tick } from './arrival.ts';
import { universe } from './context.ts';
import { runAction } from './dispatch.ts';
import { raid } from './fight.ts';
import { stateFor } from './state.ts';

type Game = ReturnType<typeof testCtx>;
type PlanetFields = NonNullable<Parameters<typeof addPlanet>[2]>;

const HOUR = 3_600_000;
const ONE_DAY = 24 * HOUR;
// A moment shortly after the reward day changes (00:05 UTC).
const MORNING = 20 * ONE_DAY + 5 * 60_000 + 1000;

/** An object from pairs of a key and a value. */
const fields = (...pairs: [string, unknown][]): Record<string, unknown> =>
  Object.fromEntries(pairs);

/** Levels or counts by name: `levels(['rl', 2])`. */
const levels = (...pairs: [string, number][]): Record<string, number> =>
  Object.fromEntries(pairs);

const STOCK = levels(['m', 1e9], ['c', 1e9], ['d', 1e9]);

/** The values the achievements count now, worked out here and not by the module: research and the main planet. */
function valuesNow(game: Game, playerId: string): Record<string, number> {
  const user = game.players.get(playerId)!;
  const home = game.planets.home(playerId);
  const moment = game.now();
  const values: Record<string, number> = {};
  const store = (category: string, found: Record<string, number>): void => {
    for (const [name, value] of Object.entries(found))
      values[`${category}:${name}`] = value;
  };
  store('research', settleR(user, moment).research);
  if (home) {
    const planet = settle(home, moment, universe(game));
    store('buildings', planet.b);
    store('ships', planet.ships);
    store('defense', planet.def);
  }
  return values;
}

/** How a look behaved before: it records the progress and the day, and shows them. */
class Legacy {
  private readonly best = new Map<string, number>();
  private lastDay: number | undefined;
  private streak = 0;

  look(
    game: Game,
    playerId: string,
  ): { progress: Record<string, number>; streak: number } {
    for (const [metric, value] of Object.entries(valuesNow(game, playerId)))
      if (value > (this.best.get(metric) ?? 0)) this.best.set(metric, value);
    const today = rewardDayOf(game.now());
    if (this.lastDay === undefined) {
      this.streak = 1;
      this.lastDay = today;
    } else if (today > this.lastDay) {
      this.streak = today === this.lastDay + 1 ? this.streak + 1 : 1;
      this.lastDay = today;
    }
    return { progress: Object.fromEntries(this.best), streak: this.streak };
  }
}

/** Anna with a shipyard and stock, at the start of a reward day. */
function world(): { game: Game; playerId: string } {
  const game = testCtx(MORNING);
  const anna = addUser(game, 'Anna', { research: { comb: 1 } });
  addPlanet(
    game,
    anna.id,
    fields(
      ['b', levels(['yard', 1], ['metal', 3])],
      ['res', STOCK],
    ) as PlanetFields,
  );
  return { game, playerId: anna.id };
}

/** The values of research, buildings, ships and defense; the counters of the actions (`yard:order`, `fleet:send`) were never part of a look's writes. */
const counted = (progress: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(progress).filter(([metric]) =>
      /^(research|buildings|ships|defense):/.test(metric),
    ),
  );

const look = (game: Game, playerId: string) =>
  achievementState(game, game.players.get(playerId)!);

/** Moves the clock of the test. */
const advance = (game: Game, milliseconds: number): void => {
  game.clock['t'] += milliseconds;
};

const countOf = (game: Game, table: string): unknown =>
  game.db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

/** An order of the shipyard. */
const order = (count: number) =>
  ({ type: 'order', key: 'lf', ['n']: count }) as never;

describe('a read writes nothing', () => {
  const changes = (game: Game): number =>
    game.db.prepare('SELECT total_changes()').pluck().get() as number;

  it('does not change the database: the achievements and the whole state', () => {
    const { game, playerId } = world();
    // The first look of a day fixes the median of the daily reward (#479) and
    // the first state makes the highscore pass: two writes of their own, not
    // of this change. After them a look writes nothing at all.
    stateFor(game, game.players.get(playerId)!);
    const before = changes(game);
    look(game, playerId);
    stateFor(game, game.players.get(playerId)!);
    expect(changes(game)).toBe(before);
    // Nothing of what the look worked out was stored.
    expect(countOf(game, 'achievement_progress')).toBe(0);
    expect(countOf(game, 'daily_rewards')).toBe(0);
  });

  it('still shows what it would have stored: the present values and today as a day of the streak', () => {
    const { game, playerId } = world();
    expect(look(game, playerId)).toMatchObject({
      progress: {
        'buildings:metal': 3,
        'buildings:yard': 1,
        'research:comb': 1,
      },
      daily: { streak: 1, claimed: false },
    });
  });
});

describe('the same progress and streak as before, over a sequence', () => {
  it('player who acts every day and looks after every step: the same at every look', () => {
    const { game, playerId } = world();
    const before = new Legacy();
    const compare = (): void => {
      const shown = look(game, playerId);
      const then = before.look(game, playerId);
      expect(counted(shown.progress)).toEqual(counted(then.progress));
      expect(shown.daily!.streak).toBe(then.streak);
    };
    compare();
    for (let round = 0; round < 5; round++) {
      runAction(game, playerId, order(2));
      compare();
      advance(game, 3 * HOUR);
      tick(game);
      compare();
      runAction(game, playerId, { type: 'claimDailyReward' });
      compare();
      advance(game, 21 * HOUR);
      tick(game);
      compare();
    }
    // Five days claimed, and the day after them is shown as the sixth.
    expect(look(game, playerId).daily!.streak).toBe(6);
  });

  it('a peak that an action lowers is kept when the player looked before', () => {
    const { game, playerId } = world();
    const before = new Legacy();
    before.look(game, playerId);
    runAction(game, playerId, { type: 'demolish', key: 'metal' });
    game.clock['t'] = game.planets.home(playerId)!.bq!.end;
    const shown = look(game, playerId);
    const then = before.look(game, playerId);
    expect(valuesNow(game, playerId)['buildings:metal']).toBe(2);
    expect(shown.progress['buildings:metal']).toBe(3);
    expect(then.progress['buildings:metal']).toBe(3);
  });

  it('keeps a peak that no look saw, which the old rule lost: never lower, here higher', () => {
    const { game, playerId } = world();
    runAction(game, playerId, { type: 'demolish', key: 'metal' });
    game.clock['t'] = game.planets.home(playerId)!.bq!.end;
    const then = new Legacy().look(game, playerId);
    expect(then.progress['buildings:metal']).toBe(2);
    expect(look(game, playerId).progress['buildings:metal']).toBe(3);
  });

  it('an action counts the day without a look; a claim and a request of the session too', () => {
    const { game, playerId } = world();
    runAction(game, playerId, order(1));
    const stored = (): unknown =>
      game.db.prepare('SELECT streak, last_day FROM daily_rewards').get();
    const today = rewardDayOf(game.now());
    expect(stored()).toEqual({ streak: 1, last_day: today });
    advance(game, ONE_DAY);
    recordVisitDay(game, playerId);
    expect(stored()).toEqual({ streak: 2, last_day: today + 1 });
    advance(game, ONE_DAY);
    runAction(game, playerId, { type: 'claimDailyReward' });
    expect(stored()).toEqual({ streak: 3, last_day: today + 2 });
  });

  it('a login records the day: the session start of the server', () => {
    const { game, playerId } = world();
    expect(countOf(game, 'daily_rewards')).toBe(0);
    startSession(game, testConfig(), playerId);
    expect(
      game.db.prepare('SELECT streak FROM daily_rewards').pluck().get(),
    ).toBe(1);
  });

  it('switched off, the round records neither the progress nor the day on an action', () => {
    const { game, playerId } = world();
    game.admin.putSettings([
      ['roundAchievements', 0],
      ['roundDaily', 0],
    ]);
    runAction(game, playerId, order(1));
    recordVisitDay(game, playerId);
    expect(countOf(game, 'achievement_progress')).toBe(0);
    expect(countOf(game, 'daily_rewards')).toBe(0);
  });

  it('days on which the player only looks count through the session: the first authenticated request of a day, one write per day', () => {
    const { game, playerId } = world();
    const before = new Legacy();
    const token = startSession(game, testConfig(), playerId);
    before.look(game, playerId);
    const changes = (): number =>
      game.db.prepare('SELECT total_changes()').pluck().get() as number;
    for (let counter = 0; counter < 3; counter++) {
      advance(game, ONE_DAY);
      // The request of the session counts the day; a look is no write.
      const start = changes();
      expect(sessionUser(game, token)).not.toBeNull();
      const counted = changes() - start;
      // The row of the streak is the one write of the day; the activity of
      // the session may not write at all.
      expect(counted).toBeLessThanOrEqual(1);
      expect(sessionUser(game, token)).not.toBeNull();
      expect(changes() - start).toBe(counted);
      const shown = look(game, playerId);
      expect(shown.daily!.streak).toBe(before.look(game, playerId).streak);
      expect(shown.daily!.streak).toBe(counter + 2);
      expect(
        game.db.prepare('SELECT streak FROM daily_rewards').pluck().get(),
      ).toBe(counter + 2);
    }
  });

  it('a request in a round with the daily reward off counts nothing', () => {
    const { game, playerId } = world();
    const token = startSession(game, testConfig(), playerId);
    game.admin.putSettings([['roundDaily', 0]]);
    advance(game, ONE_DAY);
    sessionUser(game, token);
    expect(
      game.db.prepare('SELECT last_day FROM daily_rewards').pluck().get(),
    ).toBe(rewardDayOf(MORNING));
  });
});

describe('an action keeps the peak before it lowers it', () => {
  it('stored missiles torn down at once: the player who looked before still sees the peak', () => {
    const game = testCtx(MORNING);
    const anna = addUser(game, 'Anna');
    addPlanet(
      game,
      anna.id,
      fields(
        ['g', 1],
        ['s', 1],
        ['p', 5],
        ['b', levels(['silo', 4])],
        ['def', levels(['ipm', 10])],
      ) as PlanetFields,
    );
    const before = new Legacy();
    expect(before.look(game, anna.id).progress['defense:ipm']).toBe(10);
    runAction(game, anna.id, {
      type: 'tearDownMissiles',
      planet: 'p1_1_5',
      key: 'ipm',
      ['n']: 4,
    } as never);
    expect(valuesNow(game, anna.id)['defense:ipm']).toBe(6);
    expect(look(game, anna.id).progress['defense:ipm']).toBe(10);
    expect(before.look(game, anna.id).progress['defense:ipm']).toBe(10);
  });
});

describe('the clock writes the peak before it lowers the main planet', () => {
  it('keepPeak stores the values of the main planet and only of it', () => {
    const { game, playerId } = world();
    const home = game.planets.home(playerId)!;
    keepPeak(game, settle(home, game.now(), universe(game)));
    const stored = (metric: string): unknown =>
      game.db
        .prepare('SELECT value FROM achievement_progress WHERE metric = ?')
        .pluck()
        .get(metric);
    expect(stored('buildings:metal')).toBe(3);
    // A planet that is not the main planet counts for nothing.
    const other = addPlanet(
      game,
      playerId,
      fields(
        ['g', 2],
        ['s', 2],
        ['p', 2],
        ['b', levels(['crystal', 9])],
      ) as PlanetFields,
    );
    keepPeak(game, other);
    expect(stored('buildings:crystal')).toBeUndefined();
  });

  it('a battle lowers the defense of the main planet and the clock stores its peak for the owner, who never looked', () => {
    const game = testCtx(1_000_000, 42);
    addUser(game, 'Anna');
    addUser(game, 'Bert');
    addPlanet(
      game,
      'u_Anna',
      fields(['g', 1], ['s', 1], ['p', 5]) as PlanetFields,
    );
    const target = addPlanet(
      game,
      'u_Bert',
      fields(
        ['g', 1],
        ['s', 2],
        ['p', 6],
        ['def', levels(['rl', 2])],
        ['res', levels(['m', 9000], ['c', 6000], ['d', 3000])],
      ) as PlanetFields,
    );
    const fleet = fields(
      ['id', 'f1'],
      ['owner', 'u_Anna'],
      ['from', 'p1_1_5'],
      ['fromC', fields(['g', 1], ['s', 1], ['p', 5])],
      ['to', target.id],
      ['toC', fields(['g', 1], ['s', 2], ['p', 6])],
      ['mission', 'attack'],
      ['ships', levels(['bs', 20], ['lc', 50])],
      ['cargo', levels(['m', 0], ['c', 0], ['d', 100])],
      ['dep', game.now() - 10],
      ['arr', game.now()],
      ['ret', game.now() + 10],
      ['state', 'out'],
      ['recalled', false],
      ['fuel', 1],
    ) as unknown as Parameters<typeof raid>[1];
    game.fleets.save(fleet);
    const player = (name: string) =>
      fields(['name', name], ['research', {}], ['rq', null]);
    const arrival = fields(
      ['t', target],
      ['att', player('Anna')],
      ['def', player('Bert')],
    ) as unknown as Parameters<typeof raid>[2];
    raid(game, fleet, arrival);
    expect(game.planets.get(target.id)!.def.rl ?? 0).toBeLessThan(2);
    // The clock stores the peak before the battle lowers it, in the table
    // and not in memory (owner, 2026-12-03): a restart does not lose it.
    expect(look(game, 'u_Bert').progress['defense:rl']).toBe(2);
    expect(
      game.db
        .prepare(
          "SELECT value FROM achievement_progress WHERE metric = 'defense:rl'",
        )
        .pluck()
        .get(),
    ).toBe(2);
  });

  it('a missile at a moon uses the Abfangraketen of the main planet: the planet keeps its peak too', () => {
    const game = testCtx(1_000_000, 54);
    const anna = addUser(game, 'Anna', { research: { impulse: 1 } });
    addUser(game, 'Bert', { research: { energy: 12 } });
    addPlanet(
      game,
      anna.id,
      fields(
        ['g', 1],
        ['s', 1],
        ['p', 5],
        ['b', levels(['yard', 1], ['silo', 4])],
        ['def', levels(['ipm', 10])],
      ) as PlanetFields,
    );
    addPlanet(
      game,
      'u_Bert',
      fields(
        ['g', 1],
        ['s', 3],
        ['p', 6],
        ['def', levels(['abm', 3])],
      ) as PlanetFields,
    );
    addPlanet(
      game,
      'u_Bert',
      fields(
        ['g', 1],
        ['s', 3],
        ['p', 6],
        ['id', 'm1_3_6'],
        ['kind', 'moon'],
        ['name', 'Trabant'],
        ['def', levels(['rl', 50])],
      ) as PlanetFields,
    );
    runAction(game, 'u_Anna', {
      type: 'missile',
      planet: 'p1_1_5',
      to: fields(['g', 1], ['s', 3], ['p', 6], ['kind', 'moon']),
      ['n']: 3,
    } as never);
    advance(game, 10 * HOUR);
    tick(game);
    // The Abfangraketen of the planet stopped the missiles and are gone.
    expect(game.planets.home('u_Bert')!.def.abm ?? 0).toBeLessThan(3);
    expect(look(game, 'u_Bert').progress['defense:abm']).toBe(3);
  });

  it('a missile that lowers the defense of the main planet: the clock stores its peak for the owner, who never looked', () => {
    const game = testCtx(1_000_000, 54);
    const anna = addUser(game, 'Anna', { research: { impulse: 1 } });
    addUser(game, 'Bert', { research: { energy: 12 } });
    addPlanet(
      game,
      anna.id,
      fields(
        ['g', 1],
        ['s', 1],
        ['p', 5],
        ['b', levels(['yard', 1], ['silo', 4])],
        ['def', levels(['ipm', 10])],
      ) as PlanetFields,
    );
    addPlanet(
      game,
      'u_Bert',
      fields(
        ['g', 1],
        ['s', 3],
        ['p', 6],
        ['name', 'Beta'],
        ['def', levels(['rl', 100], ['gauss', 10], ['abm', 2])],
      ) as PlanetFields,
    );
    runAction(game, 'u_Anna', {
      type: 'missile',
      planet: 'p1_1_5',
      to: fields(['g', 1], ['s', 3], ['p', 6], ['kind', 'planet']),
      ['n']: 10,
    } as never);
    advance(game, 10 * HOUR);
    tick(game);
    expect(game.planets.home('u_Bert')!.def.rl ?? 0).toBeLessThan(100);
    // Bert never looked; his peak was stored at the strike, not lost with the defense.
    expect(look(game, 'u_Bert').progress['defense:rl']).toBe(100);
    expect(
      game.db
        .prepare(
          "SELECT value FROM achievement_progress WHERE user_id = 'u_Bert' AND metric = 'defense:rl'",
        )
        .pluck()
        .get(),
    ).toBe(100);
  });
});
