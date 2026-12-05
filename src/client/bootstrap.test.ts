// The start of the page (#614): the parts are declared by the modules and
// walked in order; the order of today is pinned, so a module that moves
// changes it only on purpose.
import { describe, expect, it, vi } from 'vitest';
import { assembleParts, PARTS, startClient } from './bootstrap.ts';
import type { ClientPart } from './part.ts';

const part = (order: number, name: string): ClientPart => ({
  order,
  name,
  start: () => undefined,
});

describe('the start parts of the page (#614)', () => {
  it('start in the order of today: ui, errors, session, maintenance, dispatch, routing, links, clock, boot', () => {
    expect(PARTS.map((entry) => [entry.order, entry.name])).toEqual([
      [10, 'ui'],
      [20, 'errors'],
      [30, 'session'],
      [40, 'maintenance'],
      [50, 'dispatch'],
      [60, 'routing'],
      [70, 'links'],
      [80, 'clock'],
      [90, 'boot'],
    ]);
  });

  it('give every part an own number and an own name', () => {
    expect(new Set(PARTS.map((entry) => entry.order)).size).toBe(PARTS.length);
    expect(new Set(PARTS.map((entry) => entry.name)).size).toBe(PARTS.length);
  });

  it('starts every part once, in order', () => {
    const seen: string[] = [];
    const parts = [30, 10, 20].map((order) => ({
      order,
      name: `part${order}`,
      start: () => void seen.push(`part${order}`),
    }));
    startClient(assembleParts([['one', parts]]));
    expect(seen).toEqual(['part10', 'part20', 'part30']);
  });

  it('takes a single part or a list from each module', () => {
    const parts = assembleParts([
      ['alpha', part(2, 'second')],
      ['gamma', [part(1, 'first'), part(3, 'third')]],
    ]);
    expect(parts.map((entry) => entry.name)).toEqual([
      'first',
      'second',
      'third',
    ]);
  });

  it('stops with both files named when two parts share an order or a name', () => {
    expect(() =>
      assembleParts([
        ['alpha', part(1, 'first')],
        ['gamma', part(1, 'other')],
      ]),
    ).toThrow(
      /order 1 is used by src\/client\/alpha\.ts and src\/client\/gamma\.ts/,
    );
    expect(() =>
      assembleParts([
        ['alpha', part(1, 'same')],
        ['gamma', part(2, 'same')],
      ]),
    ).toThrow(
      /name same is used by src\/client\/alpha\.ts and src\/client\/gamma\.ts/,
    );
  });

  it('runs the start of a part when called, and not before', () => {
    const start = vi.fn();
    const parts = assembleParts([['alpha', { order: 1, name: 'only', start }]]);
    expect(start).not.toHaveBeenCalled();
    startClient(parts);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
