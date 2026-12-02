// The generator of the frozen powers (#556, 6): what it writes is the table
// of power-table.ts on the engine it runs on (determinism.test.ts holds the
// checked-in table equal to the server's Node).
import { describe, expect, it } from 'vitest';
import { BASES, renderTable, TOP } from '../../scripts/power-table.ts';
import { POWERS, TABLE_TOP } from '../core/power-table.ts';

describe('the generator of the frozen powers (#556)', () => {
  it('writes every base of the table to the top exponent, from Math.pow', () => {
    expect([...POWERS.keys()]).toEqual([...BASES]);
    expect(TOP).toBe(TABLE_TOP);
    const source = renderTable('Node vX');
    expect(source).toContain('written on Node vX');
    expect(source).toContain(`export const TABLE_TOP = ${TOP};`);
    for (const base of BASES)
      expect(source).toContain(
        `[\n    ${base},\n    [${Array.from({ length: TOP + 1 }, (_, e) => JSON.stringify(Math.pow(base, e))).join(', ')}],`,
      );
  });
});
