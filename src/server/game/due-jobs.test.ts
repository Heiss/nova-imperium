// The due jobs of the game clock (#377, owner, 2026-11-30): a feature stores a
// job with a due time, and the tick runs it in time order with the fleets and
// the planned starts, the arrivals first at an equal time, also after a pause.
import { describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../../core/types.ts';
import { addPlanet, addUser, testCtx } from '../test-helpers.ts';
import { tick } from './arrival.ts';
import { assembleDueJobs } from './assemble.ts';
import { DUE_JOBS } from './due-jobs.ts';
import type { DueJobHandlers, ServerFeature } from './feature.ts';

const arriving = (id: string, arr: number): Fleet => ({
  id,
  owner: 'u_Anna',
  from: 'p1_1_5',
  fromC: { g: 1, s: 1, p: 5 },
  to: 'p1_1_6',
  toC: { g: 1, s: 1, p: 6 },
  mission: 'transport',
  ships: { sc: 1 },
  cargo: { m: 0, c: 0, d: 0 },
  dep: arr - 100,
  arr,
  ret: arr + 10_000_000,
  state: 'out',
  recalled: false,
  fuel: 0,
});

function world() {
  const ctx = testCtx(1_000_000);
  addUser(ctx, 'Anna');
  addPlanet(ctx, 'u_Anna', { p: 5 });
  addPlanet(ctx, 'u_Anna', { p: 6 });
  return ctx;
}

describe('the due jobs in the tick (#377)', () => {
  it('changes nothing while no job is stored', () => {
    const ctx = world();
    const now = ctx.now();
    ctx.fleets.save(arriving('f1', now - 10));
    expect(tick(ctx, undefined, DUE_JOBS)).toBe(1);
    expect(ctx.dueJobs.all()).toEqual([]);
  });

  it('does not read the table while no kind is registered', () => {
    const ctx = world();
    ctx.dueJobs.add('vote', ctx.now() - 5);
    const read = vi.spyOn(ctx.dueJobs, 'nextDue');
    expect(tick(ctx)).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(ctx.dueJobs.all()).toHaveLength(1);
  });

  it('runs a due job once, with its data, and removes it', () => {
    const ctx = world();
    const now = ctx.now();
    const seen: unknown[] = [];
    const jobs: DueJobHandlers = {
      vote: (_c, job) => void seen.push([job.kind, job.due, job.data]),
    };
    ctx.dueJobs.add('vote', now - 5, { id: 7 });
    ctx.dueJobs.add('vote', now + 1000, 'later');
    expect(tick(ctx, undefined, jobs)).toBe(1);
    expect(seen).toEqual([['vote', now - 5, { id: 7 }]]);
    expect(ctx.dueJobs.all().map((j) => j.data)).toEqual(['later']);
    expect(tick(ctx, undefined, jobs)).toBe(0);
  });

  it('runs jobs and fleets in time order, the fleets first at an equal time', () => {
    const ctx = world();
    const now = ctx.now();
    const order: string[] = [];
    const jobs: DueJobHandlers = {
      mark: (c, job) => {
        order.push(
          `${String(job.data)}:${c.fleets.get('early')?.state === 'out' ? 'early-flying' : 'early-landed'},${c.fleets.get('same')?.state === 'out' ? 'same-flying' : 'same-landed'}`,
        );
      },
    };
    ctx.fleets.save(arriving('early', now - 300));
    ctx.fleets.save(arriving('same', now - 100));
    ctx.dueJobs.add('mark', now - 200, 'between');
    ctx.dueJobs.add('mark', now - 100, 'equal');
    ctx.dueJobs.add('mark', now - 50, 'after');
    tick(ctx, undefined, jobs);
    // The fleet's transport returns at once in this tick; only the order of
    // landing against the jobs is read: the arrival of 'same' comes first at
    // the equal second.
    expect(order[0]).toBe('between:early-landed,same-flying');
    expect(order[1]).toBe('equal:early-landed,same-landed');
    expect(order[2]).toBe('after:early-landed,same-landed');
  });

  it('runs a job that the server missed during a pause when it starts again', () => {
    const ctx = world();
    const ran: number[] = [];
    const jobs: DueJobHandlers = { late: (_c, j) => void ran.push(j.due) };
    ctx.dueJobs.add('late', ctx.now() + 100);
    expect(tick(ctx, undefined, jobs)).toBe(0);
    ctx.clock.t += 5000;
    expect(tick(ctx, undefined, jobs)).toBe(1);
    expect(ran).toEqual([1_000_100]);
  });

  it('runs a job that a job adds in the same tick when it is due too', () => {
    const ctx = world();
    const now = ctx.now();
    const order: string[] = [];
    const jobs: DueJobHandlers = {
      first: (c) => {
        order.push('first');
        c.dueJobs.add('second', now - 1);
      },
      second: () => void order.push('second'),
    };
    ctx.dueJobs.add('first', now - 10);
    expect(tick(ctx, undefined, jobs)).toBe(2);
    expect(order).toEqual(['first', 'second']);
  });

  it('logs a job that fails, rolls back what it did, removes it and runs the others', () => {
    const ctx = world();
    const now = ctx.now();
    const ran: string[] = [];
    const jobs: DueJobHandlers = {
      broken: (c) => {
        c.dueJobs.add('side', now + 1);
        throw new Error('boom');
      },
      fine: () => void ran.push('fine'),
    };
    ctx.dueJobs.add('broken', now - 20);
    ctx.dueJobs.add('fine', now - 10);
    const logs: string[] = [];
    expect(tick(ctx, (m) => void logs.push(m), jobs)).toBe(2);
    expect(ran).toEqual(['fine']);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/Due job \d+ \(broken\) failed and was removed/);
    expect(ctx.dueJobs.all()).toEqual([]);
  });

  it('logs and removes a job of a kind no feature handles', () => {
    const ctx = world();
    ctx.dueJobs.add('gone', ctx.now() - 1);
    const logs: string[] = [];
    tick(ctx, (m) => void logs.push(m), { other: () => {} });
    expect(logs[0]).toContain('(gone) failed and was removed');
    expect(ctx.dueJobs.all()).toEqual([]);
  });

  it('does not take a kind that is an inherited property of an object', () => {
    const ctx = world();
    ctx.dueJobs.add('toString', ctx.now() - 1);
    const logs: string[] = [];
    tick(ctx, (m) => void logs.push(m), { other: () => {} });
    expect(logs).toHaveLength(1);
  });
});

describe('the repository of the due jobs (#377)', () => {
  it('lists the jobs by due time and id, and finds the next one but the skipped', () => {
    const ctx = world();
    const a = ctx.dueJobs.add('k', 30);
    const b = ctx.dueJobs.add('k', 10);
    const c = ctx.dueJobs.add('k', 10);
    expect(ctx.dueJobs.all().map((j) => j.id)).toEqual([b, c, a]);
    expect(ctx.dueJobs.nextDue(20, [])?.id).toBe(b);
    expect(ctx.dueJobs.nextDue(20, [b])?.id).toBe(c);
    expect(ctx.dueJobs.nextDue(20, [b, c])).toBeNull();
    expect(ctx.dueJobs.nextDue(30, [b, c])?.id).toBe(a);
    expect(ctx.dueJobs.get(a)).toEqual({
      id: a,
      kind: 'k',
      due: 30,
      data: null,
    });
    expect(ctx.dueJobs.delete(a)).toBe(true);
    expect(ctx.dueJobs.delete(a)).toBe(false);
    expect(ctx.dueJobs.get(a)).toBeNull();
  });
});

describe('the list of the due job kinds (#377)', () => {
  const feature = (jobs: DueJobHandlers): ServerFeature => ({ dueJobs: jobs });
  it('collects the kinds of every feature', () => {
    const one = () => {};
    const two = () => {};
    const all = assembleDueJobs([
      ['a', feature({ one })],
      ['b', feature({ two })],
      ['c', {}],
    ]);
    expect(all).toEqual({ one, two });
  });

  it('stops the start when a kind is defined twice, naming both files', () => {
    expect(() =>
      assembleDueJobs([
        ['a', feature({ vote: () => {} })],
        ['b', feature({ vote: () => {} })],
      ]),
    ).toThrow(/src\/server\/a\.ts.*src\/server\/b\.ts/s);
  });

  it('holds no kind before a feature registers one', () => {
    expect(Object.keys(DUE_JOBS)).toEqual([]);
  });
});
