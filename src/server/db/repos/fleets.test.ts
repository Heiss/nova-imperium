import { describe, expect, it } from 'vitest';
import { dueAt } from '../../../core/holding.ts';
import type { Fleet } from '../../../core/types.ts';
import { addUser, testCtx } from '../../test-helpers.ts';

const base = {
  owner: 'u_Anna',
  from: 'a',
  fromC: { g: 1, s: 2, p: 3 },
  to: 'b',
  toC: { g: 4, s: 5, p: 6 },
  mission: 'attack' as const,
  ships: { lf: 3 },
  cargo: { m: 1, c: 2, d: 3 },
  dep: 0,
  recalled: false,
  fuel: 41,
};

const fleet = (over: Partial<Fleet> & Pick<Fleet, 'id'>): Fleet => ({
  ...base,
  arr: 50,
  ret: 100,
  state: 'out',
  ...over,
});

describe('fleets repository', () => {
  it('saves and reads a fleet with its ships and cargo', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const f = fleet({ id: 'f1', ships: { lf: 3, sc: 0, hf: 1 } });
    ctx.fleets.save(f);
    expect(ctx.fleets.get('f1')).toEqual({ ...f, ships: { lf: 3, hf: 1 } });
    expect(ctx.fleets.get('none')).toBeNull();
  });

  it('updates only the state, cargo, return, recall and ships', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'f1' }));
    const next = fleet({
      id: 'f1',
      state: 'back',
      recalled: true,
      ret: 77,
      cargo: { m: 9, c: 8, d: 7 },
      ships: { lf: 1 },
      arr: 999,
      fuel: 1,
    });
    ctx.fleets.save(next);
    expect(ctx.fleets.get('f1')).toEqual({ ...next, arr: 50, fuel: 41 });
    expect(ctx.db.prepare('SELECT recalled FROM fleets').pluck().get()).toBe(1);
  });

  it('orders the fleets of the same second: return, hold, arrival, then the start, then the sequence number (#556, 3)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    // All due at 50; the ids sort against the expected order.
    ctx.fleets.save(fleet({ id: 'a', arr: 50, ret: 90, dep: 9 }));
    ctx.fleets.save(fleet({ id: 'b', arr: 50, ret: 90, dep: 5 }));
    ctx.fleets.save(fleet({ id: 'z', arr: 50, ret: 90, dep: 5 }));
    ctx.fleets.save(fleet({ id: 'y', arr: 50, ret: 90, dep: 5 }));
    ctx.fleets.save(
      fleet({ id: 'c', arr: 30, hold: 20, state: 'hold', ret: 90, dep: 1 }),
    );
    ctx.fleets.save(fleet({ id: 'd', arr: 10, ret: 50, state: 'back' }));
    // A later save of a fleet keeps its place among the written ones.
    ctx.fleets.save(fleet({ id: 'b', arr: 50, ret: 91, dep: 5 }));
    expect(ctx.fleets.due(50).map((f) => f.id)).toEqual([
      'd',
      'c',
      'b',
      'z',
      'y',
      'a',
    ]);
    // The sequence number is a column of its own (owner, 2026-12-01).
    expect(
      ctx.db.prepare('SELECT id, seq FROM fleets ORDER BY seq').all(),
    ).toEqual([
      { id: 'a', seq: 1 },
      { id: 'b', seq: 2 },
      { id: 'z', seq: 3 },
      { id: 'y', seq: 4 },
      { id: 'c', seq: 5 },
      { id: 'd', seq: 6 },
    ]);
    // The next due fleet but those passed over (#556, 2).
    expect(ctx.fleets.nextDue(50, ['d', 'c'])?.id).toBe('b');
    expect(ctx.fleets.nextDue(50, ['d', 'c', 'b', 'z', 'y', 'a'])).toBeNull();
  });

  it('finds the due fleets in time order and counts them per player', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    addUser(ctx, 'Bert');
    ctx.fleets.save(fleet({ id: 'f1', arr: 50, ret: 100, dep: 2 }));
    ctx.fleets.save(
      fleet({ id: 'f2', arr: 10, ret: 40, state: 'back', dep: 1 }),
    );
    ctx.fleets.save(fleet({ id: 'f3', arr: 70, ret: 140, dep: 1 }));
    ctx.fleets.save(fleet({ id: 'f0', arr: 40, ret: 50, owner: 'u_Bert' }));
    // At the same time a return before an arrival (#556, 3).
    expect(ctx.fleets.due(60).map((f) => f.id)).toEqual(['f2', 'f0', 'f1']);
    expect(ctx.fleets.due(39).map((f) => f.id)).toEqual([]);
    expect(ctx.fleets.due(40).map((f) => f.id)).toEqual(['f2', 'f0']);
    expect(ctx.fleets.nextDue(60, [])?.id).toBe('f2');
    expect(ctx.fleets.nextDue(39, [])).toBeNull();
    expect(ctx.fleets.count('u_Anna')).toBe(3);
    expect(ctx.fleets.count('u_Bert')).toBe(1);
    expect(ctx.fleets.count('nobody')).toBe(0);
    expect(ctx.fleets.all().map((f) => f.id)).toEqual(['f0', 'f2', 'f3', 'f1']);
  });

  it('keeps the main target of missiles and leaves them out of the slots asked (#54)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const missiles = fleet({
      id: 'f1',
      mission: 'missile',
      ships: { ipm: 4 },
      aim: 'gauss',
    });
    ctx.fleets.save(missiles);
    ctx.fleets.save(fleet({ id: 'f2', mission: 'missile', ships: { ipm: 1 } }));
    ctx.fleets.save(fleet({ id: 'f3' }));
    expect(ctx.fleets.get('f1')).toEqual(missiles);
    expect(ctx.fleets.get('f2')).not.toHaveProperty('aim');
    // The main target is written once, like the gift.
    ctx.fleets.save({ ...missiles, aim: 'rl', state: 'back' });
    expect(ctx.fleets.get('f1')).toMatchObject({ aim: 'gauss', state: 'back' });
    expect(ctx.fleets.count('u_Anna')).toBe(3);
    expect(ctx.fleets.count('u_Anna', [])).toBe(3);
    expect(ctx.fleets.count('u_Anna', ['missile'])).toBe(1);
    expect(ctx.fleets.count('u_Anna', ['missile', 'attack'])).toBe(0);
  });

  it('writes every extra column a fleet has at once: holding time, gift, main target and union', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const all = fleet({
      id: 'f1',
      mission: 'hold',
      hold: 3_600_000,
      gift: true,
      aim: 'gauss',
      union: 'f1',
    });
    ctx.fleets.save(all);
    expect(ctx.fleets.get('f1')).toEqual(all);
  });

  it('counts and reroutes without a list as with an empty one', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'f1', mission: 'missile', ships: { ipm: 1 } }));
    ctx.fleets.save(fleet({ id: 'f2', to: 'gone' }));
    expect(ctx.fleets.count('u_Anna')).toBe(2);
    ctx.fleets.reroute('gone', 'moved');
    expect(ctx.fleets.get('f2')!.to).toBe('moved');
    ctx.fleets.reroute('b', 'moved', ['missile']);
    expect(ctx.fleets.get('f1')!.to).toBe('b');
  });

  it('deletes one fleet or all', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'f1' }));
    ctx.fleets.save(fleet({ id: 'f2' }));
    ctx.fleets.delete('f1');
    expect(ctx.fleets.all().map((f) => f.id)).toEqual(['f2']);
    ctx.fleets.deleteAll();
    expect(ctx.fleets.all()).toEqual([]);
    expect(
      ctx.db.prepare('SELECT COUNT(*) FROM fleet_ships').pluck().get(),
    ).toBe(0);
  });

  it('reroutes the fleets of a place that is gone (#95)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'to', to: 'm1' }));
    ctx.fleets.save(fleet({ id: 'back', to: 'm1', state: 'back' }));
    ctx.fleets.save(fleet({ id: 'home', from: 'm1', to: 'x' }));
    ctx.fleets.save(fleet({ id: 'homeBack', from: 'm1', state: 'back' }));
    ctx.fleets.save(fleet({ id: 'other', from: 'q', to: 'r' }));
    ctx.fleets.reroute('m1', 'p1');
    const legs = Object.fromEntries(
      ctx.fleets.all().map((f) => [f.id, [f.from, f.to]]),
    );
    expect(legs).toEqual({
      to: ['a', 'p1'],
      back: ['a', 'm1'],
      home: ['p1', 'x'],
      homeBack: ['p1', 'b'],
      other: ['q', 'r'],
    });
    // Nothing else of a fleet changes.
    expect(ctx.fleets.get('to')).toEqual(fleet({ id: 'to', to: 'p1' }));
  });

  it('moves the fleets that hold at a place that is gone and keeps their time (#55, owner, 2026-11-19)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const hold = { mission: 'hold' as const, arr: 50, ret: 500, hold: 300 };
    ctx.fleets.save(fleet({ id: 'h1', to: 'm1', state: 'hold', ...hold }));
    ctx.fleets.save(fleet({ id: 'h2', to: 'p1', state: 'hold', ...hold }));
    ctx.fleets.save(fleet({ id: 'h3', to: 'x', state: 'hold', ...hold }));
    ctx.fleets.reroute('m1', 'p1');
    expect(ctx.fleets.get('h1')).toEqual(
      fleet({ id: 'h1', to: 'p1', state: 'hold', ...hold }),
    );
    expect(ctx.fleets.get('h2')!.to).toBe('p1');
    expect(ctx.fleets.get('h3')!.to).toBe('x');
    expect(ctx.fleets.get('h1')!.state).toBe('hold');
  });

  it('keeps the target of the missions it is told to keep, the missiles of #54', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'ships', to: 'm1', mission: 'attack' }));
    ctx.fleets.save(fleet({ id: 'ipm', to: 'm1', mission: 'missile' }));
    ctx.fleets.save(fleet({ id: 'other', to: 'x', mission: 'missile' }));
    ctx.fleets.reroute('m1', 'p1', ['missile']);
    const targets = Object.fromEntries(
      ctx.fleets.all().map((f) => [f.id, f.to]),
    );
    expect(targets).toEqual({ ships: 'p1', ipm: 'm1', other: 'x' });
    // Without a list every flight is rerouted, as before.
    ctx.fleets.reroute('m1', 'p2');
    expect(ctx.fleets.get('ipm')!.to).toBe('p2');
  });

  it('keeps the holding time of a Halten and finds it due at the end of holding (#55)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    const h = fleet({
      id: 'h1',
      mission: 'hold',
      arr: 50,
      ret: 500,
      hold: 300,
      state: 'hold',
    });
    ctx.fleets.save(h);
    expect(ctx.fleets.get('h1')).toEqual(h);
    // A Halten of 0 hours keeps its holding time; no other fleet has one.
    ctx.fleets.save({ ...h, id: 'h0', hold: 0, state: 'out' });
    expect(ctx.fleets.get('h0')).toMatchObject({ hold: 0 });
    ctx.fleets.save(fleet({ id: 'f1', arr: 60, ret: 900 }));
    expect(ctx.fleets.get('f1')).not.toHaveProperty('hold');
    expect(ctx.fleets.due(349).map((f) => f.id)).toEqual(['h0', 'f1']);
    expect(ctx.fleets.due(350).map((f) => f.id)).toEqual(['h0', 'f1', 'h1']);
    // The holding time is set at the launch and never changes.
    ctx.fleets.save({ ...h, hold: 1, state: 'back' });
    expect(ctx.fleets.get('h1')).toMatchObject({ hold: 300, state: 'back' });
  });

  it('lists the fleets flying to a place or holding there, not those on their way home (#55)', () => {
    const ctx = testCtx();
    addUser(ctx, 'Anna');
    ctx.fleets.save(fleet({ id: 'f2', to: 'p1', dep: 2 }));
    ctx.fleets.save(fleet({ id: 'f1', to: 'p1', dep: 1, state: 'back' }));
    ctx.fleets.save(
      fleet({
        id: 'f3',
        to: 'p1',
        dep: 1,
        mission: 'hold',
        state: 'hold',
        hold: 5,
      }),
    );
    ctx.fleets.save(fleet({ id: 'f4', to: 'p2', dep: 0 }));
    expect(ctx.fleets.at('p1').map((f) => f.id)).toEqual(['f3', 'f2']);
    expect(ctx.fleets.at('none')).toEqual([]);
  });

  /** A fleet in `state`, arriving at `arrival` and returning at `back`, holding `holding` ms (the keys of the model are short). */
  const timed = (
    id: string,
    state: Fleet['state'],
    arrival: number,
    back: number,
    holding?: number,
    start = 0,
  ): Fleet =>
    fleet({
      id,
      state,
      ...Object.fromEntries([
        ['arr', arrival],
        ['ret', back],
        ['dep', start],
        ...(holding === undefined
          ? []
          : [
              ['hold', holding],
              ['mission', 'hold'],
            ]),
      ]),
    });

  const stored = (context: ReturnType<typeof testCtx>): [string, number][] =>
    (
      context.db
        .prepare('SELECT id, due AS next FROM fleets ORDER BY id')
        .all() as { id: string; next: number }[]
    ).map((entry) => [entry.id, entry.next]);

  it('stores the time of the next event of every fleet from dueAt, also after an update (#480, D4)', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    context.fleets.save(timed('out1', 'out', 50, 100, 20));
    context.fleets.save(timed('hold1', 'hold', 60, 300, 30));
    context.fleets.save(timed('back1', 'back', 40, 120));
    context.fleets.save(timed('late1', 'out', 80, 160));
    expect(stored(context)).toEqual([
      ['back1', 120],
      ['hold1', 90],
      ['late1', 80],
      ['out1', 50],
    ]);
    // The arrival turns into a holding, a holding into a return, a recall
    // sets a return: each save writes the time of the next event.
    context.fleets.save(timed('out1', 'hold', 50, 100, 20));
    context.fleets.save(timed('hold1', 'back', 60, 400, 30));
    context.fleets.save(timed('late1', 'back', 80, 95));
    for (const [id, next] of stored(context))
      expect(next).toBe(dueAt(context.fleets.get(id)!));
    expect(stored(context)).toEqual([
      ['back1', 120],
      ['hold1', 400],
      ['late1', 95],
      ['out1', 70],
    ]);
  });

  it('lists the due fleets in the order of the time computed from the columns before the column existed (#480, D4)', () => {
    const context = testCtx();
    addUser(context, 'Anna');
    const states: Fleet['state'][] = ['out', 'hold', 'back'];
    // Few distinct times, so that many fleets are due at the same second.
    for (let number = 0; number < 36; number++)
      context.fleets.save(
        timed(
          `f${String(number).padStart(2, '0')}`,
          states[number % 3]!,
          10 + ((number * 7) % 5) * 10,
          20 + ((number * 11) % 4) * 10,
          (number % 4) * 5,
          number % 6,
        ),
      );
    const former = context.db.prepare(
      `SELECT id FROM (SELECT *, CASE state WHEN 'out' THEN arr WHEN 'hold' THEN arr + hold ELSE ret END AS at FROM fleets)
       WHERE at <= ? ORDER BY at, CASE state WHEN 'back' THEN 0 WHEN 'hold' THEN 1 ELSE 2 END, dep, seq, id`,
    );
    for (const seconds of [0, 15, 25, 35, 45, 70, 1000]) {
      const expected = (former.all(seconds) as { id: string }[]).map(
        (entry) => entry.id,
      );
      expect(context.fleets.due(seconds).map((found) => found.id)).toEqual(
        expected,
      );
      expect(context.fleets.nextDue(seconds, [])?.id).toBe(expected[0]);
    }
    expect(context.fleets.due(1000)).toHaveLength(36);
  });
});
