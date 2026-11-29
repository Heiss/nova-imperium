import { afterEach, describe, expect, it, vi } from 'vitest';
import { unionEditor } from './union-editor.svelte.ts';
import {
  focusUnionPlanning,
  localArrival,
  unionPlanningAnchor,
} from './union-planning.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('union planning controls', () => {
  it('focuses and scrolls to the exact plan after the next render', () => {
    const focus = vi.fn();
    const scrollIntoView = vi.fn();
    const getElementById = vi.fn(() => ({ focus, scrollIntoView }));
    let afterRender: (() => void) | undefined;
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      afterRender = callback;
    });
    vi.stubGlobal('document', { getElementById });
    focusUnionPlanning('fleet-1');
    expect(getElementById).not.toHaveBeenCalled();
    afterRender!();
    expect(unionPlanningAnchor('fleet-1')).toBe('union-planning-fleet-1');
    expect(getElementById).toHaveBeenCalledExactlyOnceWith(
      'union-planning-fleet-1',
    );
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
  });

  it('leaves the view alone when the plan is gone', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) =>
      callback(),
    );
    vi.stubGlobal('document', { getElementById: () => null });
    expect(() => focusUnionPlanning('expired')).not.toThrow();
  });

  it('sets the local date and minute, also across midnight', () => {
    const offset = vi
      .spyOn(Date.prototype, 'getTimezoneOffset')
      .mockReturnValue(-120);
    expect(localArrival(Date.UTC(2026, 10, 29, 23, 15, 12))).toBe(
      '2026-11-30T01:15',
    );
    offset.mockReturnValue(120);
    expect(localArrival(Date.UTC(2026, 10, 29, 0, 5, 12))).toBe(
      '2026-11-28T22:05',
    );
  });
});

it('opens with no selected union or contribution', () => {
  expect(unionEditor.plan).toBe('');
  expect(unionEditor.contribution).toBe('');
});
