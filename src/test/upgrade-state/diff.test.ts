import { describe, expect, it } from 'vitest';
import { judge, pathPattern, stateDifferences } from './diff.ts';

describe('the difference of two states (#653, layer 2)', () => {
  it('finds nothing in equal states', () => {
    const state = { anna: { planets: [{ deadline: 1 }], tags: ['a'] } };
    expect(stateDifferences(state, structuredClone(state))).toEqual([]);
  });

  it('names an added, a removed and a changed value by its path', () => {
    const found = stateDifferences(
      { anna: { kept: 1, gone: 2, planets: [{ deadline: 1 }] } },
      { anna: { kept: 1, fresh: 3, planets: [{ deadline: 2 }] } },
    );
    expect(found).toEqual([
      { path: 'anna.fresh', kind: 'added', after: 3 },
      { path: 'anna.gone', kind: 'removed', before: 2 },
      {
        path: 'anna.planets[0].deadline',
        kind: 'changed',
        before: 1,
        after: 2,
      },
    ]);
  });

  it('counts a longer or shorter list as added or removed entries', () => {
    expect(stateDifferences({ list: [1] }, { list: [1, 2] })).toEqual([
      { path: 'list[1]', kind: 'added', after: 2 },
    ]);
    expect(stateDifferences({ list: [1, 2] }, { list: [1] })).toEqual([
      { path: 'list[1]', kind: 'removed', before: 2 },
    ]);
  });

  it('sees a change of type, and a null that becomes a value', () => {
    expect(
      stateDifferences(
        { first: 1, second: null },
        { first: '1', second: { more: 1 } },
      ),
    ).toEqual([
      { path: 'first', kind: 'changed', before: 1, after: '1' },
      { path: 'second', kind: 'changed', before: null, after: { more: 1 } },
    ]);
  });

  it('writes a key with a dot or a bracket in brackets, so a path stays one path', () => {
    expect(stateDifferences({ 'a.b': 1 }, { 'a.b': 2 })).toEqual([
      { path: '["a.b"]', kind: 'changed', before: 1, after: 2 },
    ]);
  });
});

describe('the list of allowed differences (#653, layer 2)', () => {
  const added = (path: string) => ({
    path,
    kind: 'added' as const,
    after: 1,
  });
  const entry = (path: string, kind: 'added' | 'removed' | 'changed') => ({
    path,
    kind,
    reason: 'a reason',
  });

  it('lets a pattern stand for one key and for any index, and nothing wider', () => {
    expect(
      pathPattern('*.planets[*].deadline').test('anna.planets[12].deadline'),
    ).toBe(true);
    expect(
      pathPattern('*.planets[*].deadline').test('anna.planets.deadline'),
    ).toBe(false);
    expect(pathPattern('*.cfg').test('anna.deep.cfg')).toBe(false);
    expect(pathPattern('a.b').test('aXb')).toBe(false);
  });

  it('passes when every difference is allowed and every entry happens', () => {
    expect(
      judge([added('anna.cfg'), added('bob.cfg')], [entry('*.cfg', 'added')]),
    ).toEqual({ uncovered: [], unused: [] });
  });

  it('names a difference no entry allows', () => {
    const verdict = judge([added('anna.cfg')], [entry('*.other', 'added')]);
    expect(verdict.uncovered).toEqual([added('anna.cfg')]);
  });

  it('does not allow a kind the entry does not name', () => {
    expect(
      judge([added('anna.cfg')], [entry('*.cfg', 'changed')]).uncovered,
    ).toHaveLength(1);
  });

  it('names an entry that matches no difference', () => {
    const stale = entry('*.gone', 'removed');
    expect(
      judge([added('anna.cfg')], [entry('*.cfg', 'added'), stale]).unused,
    ).toEqual([stale]);
  });
});
