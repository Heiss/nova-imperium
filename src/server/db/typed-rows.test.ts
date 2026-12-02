// The rows of a query read into their type without a type assertion (#560).
import { describe, expect, it } from 'vitest';
import { isPlain, readRows } from './typed-rows.ts';

const readName = (row: Record<string, unknown>): string | null =>
  typeof row.name === 'string' ? row.name : null;

describe('isPlain', () => {
  it('is true of an object only: no null, no list, no number', () => {
    expect(isPlain({})).toBe(true);
    expect(isPlain({ a: 1 })).toBe(true);
    expect(isPlain(null)).toBe(false);
    expect(isPlain([])).toBe(false);
    expect(isPlain([{ name: 'a' }])).toBe(false);
    expect(isPlain(1)).toBe(false);
    expect(isPlain('a')).toBe(false);
    expect(isPlain(undefined)).toBe(false);
  });
});

describe('readRows', () => {
  it('reads each row in order, and none is no problem', () => {
    expect(readRows([{ name: 'a' }, { name: 'b' }], readName)).toEqual([
      'a',
      'b',
    ]);
    expect(readRows([], readName)).toEqual([]);
  });

  it('throws for a row that the reader does not know, and for one that is no object', () => {
    expect(() => readRows([{ name: 'a' }, { name: 1 }], readName)).toThrow(
      'has not the shape of its query',
    );
    expect(() => readRows(['a'], readName)).toThrow(
      'has not the shape of its query',
    );
    expect(() => readRows([null], readName)).toThrow(
      'has not the shape of its query',
    );
  });

  it('keeps a falsy value a reader gives (an empty text is a row)', () => {
    expect(readRows([{ name: '' }], readName)).toEqual(['']);
  });
});
