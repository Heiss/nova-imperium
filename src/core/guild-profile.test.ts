// The texts of a refused guild profile and the profile as typed (#581): the
// limits come from the constants, the words are the ones the server showed.
import { describe, expect, it } from 'vitest';
import { MAX_GUILD_TEXT, profileError, typedProfile } from './guild-checks.ts';
import { PROFILE_ERROR } from './guild-checks-texts.ts';

/** A profile as the form or the server has it: the tag, the name and the description. */
const profileOf = <T>(kuerzel: T, name: T, description: T) => ({
  ['tag' as const]: kuerzel,
  name,
  description,
});

describe('a guild profile (#581)', () => {
  it('words every refusal with the limits of the constants', () => {
    expect(PROFILE_ERROR.abbreviation).toBe(
      'Das Kürzel braucht 2 bis 8 Buchstaben oder Ziffern.',
    );
    expect(PROFILE_ERROR.name).toBe('Der Gildenname braucht 3 bis 32 Zeichen.');
    expect(PROFILE_ERROR.text).toBe(
      'Der Gildentext darf höchstens 6.000 Zeichen haben.',
    );
    expect(PROFILE_ERROR.taken).toBe(
      'Das Kürzel oder der Name ist schon vergeben.',
    );
    expect(Object.keys(PROFILE_ERROR).sort()).toEqual(
      ['name', 'taken', 'abbreviation', 'text'].sort(),
    );
  });

  it('takes the profile as typed: the tag in upper case, all trimmed, nothing given empty', () => {
    expect(typedProfile(profileOf(' ab1 ', ' Die Abc ', ' T \n'))).toEqual(
      profileOf('AB1', 'Die Abc', 'T'),
    );
    expect(typedProfile(profileOf(undefined, null, undefined))).toEqual(
      profileOf('', '', ''),
    );
  });

  it('refuses a too long tag, name and text instead of cutting them', () => {
    const accepted = profileOf('ABC', 'Die Abc', '');
    const withName = (name: string) => profileOf('ABC', name, '');
    expect(profileError(profileOf('ABCDEFGHI', 'Die Abc', ''), false)).toBe(
      'abbreviation',
    );
    expect(profileError(withName('x'.repeat(33)), false)).toBe('name');
    expect(
      profileError(
        profileOf('ABC', 'Die Abc', 'x'.repeat(MAX_GUILD_TEXT + 1)),
        false,
      ),
    ).toBe('text');
    expect(profileError(accepted, false)).toBeNull();
  });
});
