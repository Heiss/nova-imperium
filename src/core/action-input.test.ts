import { describe, expect, it } from 'vitest';
import { input } from './action-input.ts';

describe('the declaration of an action', () => {
  it('holds its class and its journal rule; the input is only a type (#582)', () => {
    expect(input({ kind: 'view', journal: {} })).toEqual({
      kind: 'view',
      journal: {},
    });
    expect(
      input<{ id: string }>({ kind: 'change', journal: { id: 'keep' } }),
    ).toEqual({ kind: 'change', journal: { id: 'keep' } });
  });
});
