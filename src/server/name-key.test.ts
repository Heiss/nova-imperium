// When two names are one name, and what to look at in the names that exist (#618).
import { describe, expect, it } from 'vitest';
import { nameFindings, nameKey, nameTaken, shown } from './name-key.ts';

const people = (...names: string[]) => names.map((name) => ({ name }));

describe('nameKey (#618)', () => {
  it.each([
    ['Anna', 'anna'],
    ['ÉMILE', 'émile'],
    ['Straße', 'STRASSE'],
    ['ΟΔΥΣΣΕΥΣ', 'οδυσσευς'],
    ['Strasse', 'STRAẞE'],
    ['straße', 'STRAẞE'],
    ['Ａｎｎａ', 'anna'],
    ['An\u200bna', 'anna'],
    ['An\u202ena', 'anna'],
    ['An\u200ena', 'anna'],
    ['An\u00adna', 'anna'],
    ['An\u2028na', 'anna'],
    ['ﬁsch', 'FISCH'],
    ['é', 'é'],
  ])('keys %j and %j alike', (a, b) => {
    expect(nameKey(a)).toBe(nameKey(b));
  });

  it.each([
    ['Anna', 'Anne'],
    ['Anna', 'An na'],
    ['Anna', 'Аnna'],
    ['Anna', 'Anna2'],
    ['I', 'İ'],
  ])('keeps %j and %j apart', (a, b) => {
    expect(nameKey(a)).not.toBe(nameKey(b));
  });

  it('lets a name that only looks alike in another script be a new name [V]', () => {
    expect(nameTaken(people('Anna'), 'Аnna')).toBe(false);
  });
});

describe('nameTaken (#618)', () => {
  it('finds a name by its key among the players', () => {
    expect(nameTaken(people('Zoë', 'Bert'), 'ZOË')).toBe(true);
    expect(nameTaken(people('Zoë', 'Bert'), 'Carl')).toBe(false);
    expect(nameTaken([], 'Carl')).toBe(false);
  });
});

describe('shown (#618)', () => {
  it('writes a dropped character as its code point and keeps the rest', () => {
    expect(shown('A\u202eb\u200b c')).toBe('A\\u{202e}b\\u{200b} c');
    expect(shown('Zoë 🚀')).toBe('Zoë 🚀');
  });
});

describe('nameFindings (#618)', () => {
  it('has nothing to say about names that are fine and different', () => {
    expect(nameFindings(people('Anna', 'Bert', 'Аnna'))).toEqual([]);
    expect(nameFindings([])).toEqual([]);
  });

  it('lists the names with hidden characters and the names that are one name', () => {
    expect(
      nameFindings(
        people('Anna', 'An\u200bna', 'Ad\u202emin', 'Émile', 'émile', 'Bert'),
      ),
    ).toEqual([
      'hidden characters: An\\u{200b}na',
      'hidden characters: Ad\\u{202e}min',
      'same name: Anna = An\\u{200b}na',
      'same name: Émile = émile',
    ]);
  });

  it('lists a group of three in one line', () => {
    expect(nameFindings(people('Anna', 'ANNA', 'Ａｎｎａ'))).toEqual([
      'same name: Anna = ANNA = Ａｎｎａ',
    ]);
  });
});
