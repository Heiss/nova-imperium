// The rows of a query read into their type without a type assertion (#560).
import { describe, expect, it } from 'vitest';
import {
  hasShape,
  isPlain,
  parsePlain,
  readOne,
  readRow,
  readRows,
} from './typed-rows.ts';

const SHAPE = { name: 'string', count: 'number' } as const;

describe('isPlain', () => {
  it('is true of an object only: no null, no list, no number', () => {
    expect(isPlain({})).toBe(true);
    expect(isPlain({ first: 1 })).toBe(true);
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
    expect(hasShape({ name: 'a', count: 1 }, SHAPE)).toBe(true);
    expect(hasShape({ name: 'a', count: 1, extra: true }, SHAPE)).toBe(true);
    expect(hasShape({ name: 'a' }, SHAPE)).toBe(false);
    expect(hasShape({ name: 'a', count: '1' }, SHAPE)).toBe(false);
    expect(hasShape({ name: 1, count: 1 }, SHAPE)).toBe(false);
    expect(hasShape({ name: null, count: 1 }, SHAPE)).toBe(false);
  });

  it('is true of every row for a shape without fields', () => {
    expect(hasShape({ anything: 1 }, {})).toBe(true);
  });
});

describe('readRows', () => {
  it('gives each row in order, and none is no problem', () => {
    expect(
      readRows(
        [
          { name: 'a', count: 1 },
          { name: 'b', count: 2 },
        ],
        SHAPE,
      ),
    ).toEqual([
      { name: 'a', count: 1 },
      { name: 'b', count: 2 },
    ]);
    expect(readRows([], SHAPE)).toEqual([]);
  });

  it('keeps an empty text and a zero: they are of their kind', () => {
    expect(readRows([{ name: '', count: 0 }], SHAPE)).toEqual([
      { name: '', count: 0 },
    ]);
  });

  it('throws for a row of another shape, and for one that is no object', () => {
    const shape = 'has not the shape of its query';
    expect(() =>
      readRows([{ name: 'a', count: 1 }, { name: 'b' }], SHAPE),
    ).toThrow(shape);
    expect(() => readRows(['a'], SHAPE)).toThrow(shape);
    expect(() => readRows([null], SHAPE)).toThrow(shape);
    expect(() => readRows([[]], SHAPE)).toThrow(shape);
  });
});

describe('the other kinds of a field', () => {
  const SHAPE_NULL = {
    text: 'string?',
    count: 'number?',
    kind: ['a', 'b'],
  } as const;

  it('lets a field be NULL where its kind says so, and no other', () => {
    expect(hasShape({ text: null, count: null, kind: 'a' }, SHAPE_NULL)).toBe(
      true,
    );
    expect(hasShape({ text: 'x', count: 1, kind: 'b' }, SHAPE_NULL)).toBe(true);
    expect(hasShape({ text: 1, count: null, kind: 'a' }, SHAPE_NULL)).toBe(
      false,
    );
    expect(hasShape({ text: null, count: 'x', kind: 'a' }, SHAPE_NULL)).toBe(
      false,
    );
    expect(
      hasShape({ text: undefined, count: null, kind: 'a' }, SHAPE_NULL),
    ).toBe(false);
    expect(
      hasShape({ text: null, count: undefined, kind: 'a' }, SHAPE_NULL),
    ).toBe(false);
    expect(hasShape({ name: null, count: 1 }, SHAPE)).toBe(false);
    expect(hasShape({ name: 'a', count: null }, SHAPE)).toBe(false);
  });

  it('takes a list of words as a text that is one of them', () => {
    expect(hasShape({ text: null, count: null, kind: 'c' }, SHAPE_NULL)).toBe(
      false,
    );
    expect(hasShape({ text: null, count: null, kind: 1 }, SHAPE_NULL)).toBe(
      false,
    );
    expect(hasShape({ text: null, count: null, kind: null }, SHAPE_NULL)).toBe(
      false,
    );
    expect(hasShape({ text: null, count: null }, SHAPE_NULL)).toBe(false);
  });
});

describe('readRow', () => {
  it('gives the row, nothing for no row, and throws for a row of another shape', () => {
    expect(readRow({ name: 'a', count: 1 }, SHAPE)).toEqual({
      name: 'a',
      count: 1,
    });
    expect(readRow(undefined, SHAPE)).toBeUndefined();
    expect(() => readRow({ name: 'a' }, SHAPE)).toThrow('has not the shape');
    expect(() => readRow(null, SHAPE)).toThrow('has not the shape');
    expect(() => readRow('a', SHAPE)).toThrow('has not the shape');
  });
});

describe('parsePlain', () => {
  it('gives the object of a text of JSON, and throws for any other value', () => {
    expect(parsePlain('{"first":[1,2],"second":null}')).toEqual({
      first: [1, 2],
      second: null,
    });
    expect(() => parsePlain('[1]')).toThrow('holds no object');
    expect(() => parsePlain('null')).toThrow('holds no object');
    expect(() => parsePlain('"a"')).toThrow('holds no object');
    expect(() => parsePlain('{')).toThrow();
  });
});

describe('readOne', () => {
  it('gives the row of a query that always has one, and throws for none or another shape', () => {
    expect(readOne({ name: 'a', count: 1 }, SHAPE)).toEqual({
      name: 'a',
      count: 1,
    });
    expect(() => readOne(undefined, SHAPE)).toThrow('gave none');
    expect(() => readOne({ name: 'a' }, SHAPE)).toThrow('has not the shape');
  });
});
