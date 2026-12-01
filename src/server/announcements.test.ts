// The name of a deleted account in the admin's server messages (#590).
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DELETED_PLAYER, withoutName } from './announcements.ts';

describe('withoutName (#590)', () => {
  it('replaces the name as a whole word, case-sensitive [V]', () => {
    const cases: [string, string][] = [
      ['Anna', DELETED_PLAYER],
      ['Grüße an Anna!', `Grüße an ${DELETED_PLAYER}!`],
      [
        'Anna, Bert und Anna.',
        `${DELETED_PLAYER}, Bert und ${DELETED_PLAYER}.`,
      ],
      ['(Anna)', `(${DELETED_PLAYER})`],
      ['Annabell', 'Annabell'],
      ['MarAnna', 'MarAnna'],
      ['Anna_1', 'Anna_1'],
      ['Anna2', 'Anna2'],
      ['ÄAnna', 'ÄAnna'],
      ['Annaé', 'Annaé'],
      ['anna und ANNA', 'anna und ANNA'],
      ['AnnaAnna Anna', `AnnaAnna ${DELETED_PLAYER}`],
      ['', ''],
    ];
    for (const [text, out] of cases)
      expect(withoutName(text, 'Anna')).toBe(out);
  });

  it('takes a name with signs of a pattern literally', () => {
    expect(withoutName('Gruß an x.y* und xay', 'x.y*')).toBe(
      `Gruß an ${DELETED_PLAYER} und xay`,
    );
    expect(withoutName('aa aaa', 'aa')).toBe(`${DELETED_PLAYER} aaa`);
  });

  it('leaves a text without the name alone, and an empty name changes nothing', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(withoutName(text, '')).toBe(text);
        expect(withoutName(text.replaceAll('Q', ''), 'Q')).toBe(
          text.replaceAll('Q', ''),
        );
      }),
    );
  });
});
