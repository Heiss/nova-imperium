// The name of a planet or moon (#214, #581): one rule and one text for the
// server and the browser; a longer name is refused, not cut.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_PLANET_NAME, planetNameError } from './planet-name.ts';
import { PLANET_NAME_ERROR } from './planet-name-texts.ts';

describe('the name of a planet or moon (#581)', () => {
  it('refuses an empty and a too long name, takes one up to the limit', () => {
    expect(MAX_PLANET_NAME).toBe(20);
    expect(planetNameError('')).toBe('empty');
    expect(planetNameError('A')).toBeNull();
    expect(planetNameError('x'.repeat(MAX_PLANET_NAME))).toBeNull();
    expect(planetNameError('x'.repeat(MAX_PLANET_NAME + 1))).toBe('long');
  });

  it('counts grapheme clusters, not UTF-16 units (#581, owner option 2)', () => {
    const smile = '\u{1F600}';
    expect(planetNameError(smile.repeat(MAX_PLANET_NAME))).toBeNull();
    expect(planetNameError(smile.repeat(MAX_PLANET_NAME + 1))).toBe('long');
    expect(planetNameError('e\u0301'.repeat(MAX_PLANET_NAME))).toBeNull();
  });

  it('refuses a flood of marks and joiners as long, whatever it segments to', () => {
    expect(planetNameError('ab' + '\u0301'.repeat(30000))).toBe('long');
    expect(planetNameError('\u{1F468}\u200d'.repeat(10000))).toBe('long');
  });

  it('takes every name of 1 to 20 characters, refuses every longer one', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: MAX_PLANET_NAME }),
        (name) => {
          expect(planetNameError(name)).toBeNull();
        },
      ),
    );
    fc.assert(
      fc.property(fc.string({ minLength: MAX_PLANET_NAME + 1 }), (name) => {
        expect(planetNameError(name)).toBe('long');
      }),
    );
  });

  it('words the refusals, the limit from the constant', () => {
    expect(PLANET_NAME_ERROR).toEqual({
      empty: 'Bitte einen Namen eingeben.',
      long: 'Der Name darf höchstens 20 Zeichen haben.',
    });
  });
});
