// The rows of a query read into their type without a type assertion (#560).
import { describe, expect, it } from 'vitest';
import { hasShape, isPlain, readRows } from './typed-rows.ts';

const SHAPE = { name: 'string', n: 'number' } as const;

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

describe('hasShape', () => {
  it('asks every field for its kind, a missing one included', () => {
    expect(hasShape({ name: 'a', n: 1 }, SHAPE)).toBe(true);
    expect(hasShape({ name: 'a', n: 1, extra: true }, SHAPE)).toBe(true);
    expect(hasShape({ name: 'a' }, SHAPE)).toBe(false);
    expect(hasShape({ name: 'a', n: '1' }, SHAPE)).toBe(false);
    expect(hasShape({ name: 1, n: 1 }, SHAPE)).toBe(false);
    expect(hasShape({ name: null, n: 1 }, SHAPE)).toBe(false);
  });

  it('is true of every row for a shape without fields', () => {
    expect(hasShape({ any: 1 }, {})).toBe(true);
  });
});

describe('readRows', () => {
  it('gives each row in order, and none is no problem', () => {
    expect(
      readRows(
        [
          { name: 'a', n: 1 },
          { name: 'b', n: 2 },
        ],
        SHAPE,
      ),
    ).toEqual([
      { name: 'a', n: 1 },
      { name: 'b', n: 2 },
    ]);
    expect(readRows([], SHAPE)).toEqual([]);
  });

  it('keeps an empty text and a zero: they are of their kind', () => {
    expect(readRows([{ name: '', n: 0 }], SHAPE)).toEqual([{ name: '', n: 0 }]);
  });

  it('throws for a row of another shape, and for one that is no object', () => {
    const shape = 'has not the shape of its query';
    expect(() => readRows([{ name: 'a', n: 1 }, { name: 'b' }], SHAPE)).toThrow(
      shape,
    );
    expect(() => readRows(['a'], SHAPE)).toThrow(shape);
    expect(() => readRows([null], SHAPE)).toThrow(shape);
    expect(() => readRows([[]], SHAPE)).toThrow(shape);
  });
});
