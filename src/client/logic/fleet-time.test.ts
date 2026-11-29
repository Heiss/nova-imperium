import { expect, it } from 'vitest';
import { hoursLabel } from './fleet-time.ts';

it('uses the singular only for a stay of one hour', () => {
  expect(hoursLabel(1)).toBe('1 Stunde');
  expect(hoursLabel(2)).toBe('2 Stunden');
});
