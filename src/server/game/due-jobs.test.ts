// The due jobs of the game clock (#377, owner, 2026-11-30): a feature stores a
// job with a due time, and the tick runs it in time order with the fleets and
// the planned starts, the arrivals first at an equal time, also after a pause.
import { describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../../core/types.ts';
import { addPlanet, addUser, setClock, testCtx } from '../test-helpers.ts';
import { tick } from './arrival.ts';
import { assembleDueJobs } from './assemble.ts';
import { DUE_JOBS } from './due-jobs.ts';
import type { DueJobHandlers, ServerFeature } from './feature.ts';

const arriving = (id: string, arrival: number): Fleet => ({
  id,
  owner: 'u_Anna',
  from: 'p1_1_5',
  fromC: { g: 1, s: 1, p: 5 },
  to: 'p1_1_6',
  toC: { g: 1, s: 1, p: 6 },
  mission: 'transport',
  ships: { ['sc']: 1 },
  cargo: { m: 0, c: 0, d: 0 },
  dep: arrival - 100,
  arr: arrival,
  ret: arrival + 10_000_000,
  state: 'out',
  recalled: false,
  fuel: 0,
});

function world() {
  const context = testCtx(1_000_000);
  addUser(context, 'Anna');
  addPlanet(context, 'u_Anna', { p: 5 });
  addPlanet(context, 'u_Anna', { p: 6 });
  return context;
}

describe('the due jobs in the tick (#377)', () => {
  it('changes nothing while no job is stored', () => {
    const context = world();
    const current = context.now();
    context.fleets.save(arriving('f1', current - 10));
    expect(tick(context, undefined, DUE_JOBS)).toBe(1);
    expect(context.dueJobs.list()).toEqual([]);
  });

  it('does not read the table while no kind is registered', () => {
    const context = world();
    context.dueJobs.store('vote', context.now() - 5);
    const read = vi.spyOn(context.dueJobs, 'nextDue');
    expect(tick(context)).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(context.dueJobs.list()).toHaveLength(1);
  });

  it('runs a due job once, with its data, and removes it', () => {
    const context = world();
    const current = context.now();
    const seen: unknown[] = [];
    const jobs: DueJobHandlers = {
      vote: (_context, entry) =>
        void seen.push([entry.kind, entry.dueAt, entry.data]),
    };
    context.dueJobs.store('vote', current - 5, { id: 7 });
    context.dueJobs.store('vote', current + 1000, 'later');
    expect(tick(context, undefined, jobs)).toBe(1);
    expect(seen).toEqual([['vote', current - 5, { id: 7 }]]);
    expect(context.dueJobs.list().map((j) => j.data)).toEqual(['later']);
    expect(tick(context, undefined, jobs)).toBe(0);
  });

  it('runs jobs and fleets in time order, the fleets first at an equal time', () => {
    const context = world();
    const current = context.now();
    const order: string[] = [];
    const jobs: DueJobHandlers = {
      mark: (inner, entry) => {
        order.push(
          `${String(entry.data)}:${inner.fleets.get('early')?.state === 'out' ? 'early-flying' : 'early-landed'},${inner.fleets.get('same')?.state === 'out' ? 'same-flying' : 'same-landed'}`,
        );
      },
    };
    context.fleets.save(arriving('early', current - 300));
    context.fleets.save(arriving('same', current - 100));
    context.dueJobs.store('mark', current - 200, 'between');
    context.dueJobs.store('mark', current - 100, 'equal');
    context.dueJobs.store('mark', current - 50, 'after');
    tick(context, undefined, jobs);
    // The fleet's transport returns at once in this tick; only the order of
    // landing against the jobs is read: the arrival of 'same' comes first at
    // the equal second.
    expect(order[0]).toBe('between:early-landed,same-flying');
    expect(order[1]).toBe('equal:early-landed,same-landed');
    expect(order[2]).toBe('after:early-landed,same-landed');
  });

  it('runs a job that the server missed during a pause when it starts again', () => {
    const context = world();
    const landed: number[] = [];
    const jobs: DueJobHandlers = {
      late: (_context, entry) => void landed.push(entry.dueAt),
    };
    context.dueJobs.store('late', context.now() + 100);
    expect(tick(context, undefined, jobs)).toBe(0);
    setClock(context, context.now() + 5000);
    expect(tick(context, undefined, jobs)).toBe(1);
    expect(landed).toEqual([1_000_100]);
  });

  it('runs a job that a job adds in the same tick when it is due too', () => {
    const context = world();
    const current = context.now();
    const order: string[] = [];
    const jobs: DueJobHandlers = {
      first: (inner) => {
        order.push('first');
        inner.dueJobs.store('second', current - 1);
      },
      second: () => void order.push('second'),
    };
    context.dueJobs.store('first', current - 10);
    expect(tick(context, undefined, jobs)).toBe(2);
    expect(order).toEqual(['first', 'second']);
  });

  it('logs a job that fails, rolls back what it did, removes it and runs the others', () => {
    const context = world();
    const current = context.now();
    const landed: string[] = [];
    const jobs: DueJobHandlers = {
      broken: (inner) => {
        inner.dueJobs.store('side', current + 1);
        throw new Error('boom');
      },
      fine: () => void landed.push('fine'),
    };
    context.dueJobs.store('broken', current - 20);
    context.dueJobs.store('fine', current - 10);
    const logs: string[] = [];
    expect(tick(context, (message) => void logs.push(message), jobs)).toBe(2);
    expect(landed).toEqual(['fine']);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/Due job \d+ \(broken\) failed and was removed/);
    expect(context.dueJobs.list()).toEqual([]);
  });

  it('logs and removes a job of a kind no feature handles', () => {
    const context = world();
    context.dueJobs.store('gone', context.now() - 1);
    const logs: string[] = [];
    tick(context, (message) => void logs.push(message), { other: () => {} });
    expect(logs[0]).toContain('(gone) failed and was removed');
    expect(context.dueJobs.list()).toEqual([]);
  });

  it('does not take a kind that is an inherited property of an object', () => {
    const context = world();
    context.dueJobs.store('toString', context.now() - 1);
    const logs: string[] = [];
    tick(context, (message) => void logs.push(message), { other: () => {} });
    expect(logs).toHaveLength(1);
  });
});

describe('the repository of the due jobs (#377)', () => {
  it('lists the jobs by due time and id, and finds the next alpha but the skipped', () => {
    const context = world();
    const third = context.dueJobs.store('k', 30);
    const first = context.dueJobs.store('k', 10);
    const second = context.dueJobs.store('k', 10);
    expect(context.dueJobs.list().map((j) => j.id)).toEqual([
      first,
      second,
      third,
    ]);
    expect(context.dueJobs.nextDue(20, [])?.id).toBe(first);
    expect(context.dueJobs.nextDue(20, [first])?.id).toBe(second);
    expect(context.dueJobs.nextDue(20, [first, second])).toBeNull();
    expect(context.dueJobs.nextDue(30, [first, second])?.id).toBe(third);
    expect(context.dueJobs.find(third)).toEqual({
      id: third,
      kind: 'k',
      dueAt: 30,
      data: null,
    });
    expect(context.dueJobs.delete(third)).toBe(true);
    expect(context.dueJobs.delete(third)).toBe(false);
    expect(context.dueJobs.find(third)).toBeNull();
  });
});

describe('the list of the due job kinds (#377)', () => {
  const feature = (jobs: DueJobHandlers): ServerFeature => ({ dueJobs: jobs });
  it('collects the kinds of every feature', () => {
    const alpha = () => {};
    const beta = () => {};
    const merged = assembleDueJobs([
      ['a', feature({ alpha })],
      ['b', feature({ beta })],
      ['c', {}],
    ]);
    expect(merged).toEqual({ alpha, beta });
  });

  it('stops the start when a kind is defined twice, naming both files', () => {
    expect(() =>
      assembleDueJobs([
        ['a', feature({ vote: () => {} })],
        ['b', feature({ vote: () => {} })],
      ]),
    ).toThrow(/src\/server\/a\.ts.*src\/server\/b\.ts/s);
  });

  it('holds no kind before a feature registers alpha', () => {
    expect(Object.keys(DUE_JOBS)).toEqual([]);
  });
});
