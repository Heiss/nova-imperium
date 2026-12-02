// A whole power of a base the same on every engine (#556, 6; owner,
// 2026-12-01): from the frozen table of power-table.ts, above it and for any
// other base by repeated multiplication, which every engine rounds alike.
import { POWERS, TABLE_TOP } from './power-table.ts';

/** `base` to the whole `exponent`; a negative one is the inverse. */
export function power(base: number, exponent: number): number {
  if (!Number.isInteger(exponent))
    throw new RangeError(`The exponent ${exponent} is not whole.`);
  if (exponent < 0) return 1 / power(base, -exponent);
  const table = POWERS.get(base);
  const from = table ? Math.min(exponent, TABLE_TOP) : 0;
  let result = table ? table[from]! : 1;
  for (let e = from; e < exponent; e++) result *= base;
  return result;
}
