// The texts of a refused guild profile and the profile as typed (#581): the
// limits come from the constants, the words are the ones the server showed.
import { describe, expect, it } from 'vitest';
import { MAX_GUILD_TEXT, profileError, typedProfile } from './guild-checks.ts';
import { PROFILE_ERROR } from './guild-checks-texts.ts';

describe('a guild profile (#581)', () => {
  it('words every refusal with the limits of the constants', () => {
    expect(PROFILE_ERROR).toEqual({
      tag: 'Das Kürzel braucht 2 bis 8 Buchstaben oder Ziffern.',
      name: 'Der Gildenname braucht 3 bis 32 Zeichen.',
      text: 'Der Gildentext darf höchstens 6.000 Zeichen haben.',
      taken: 'Das Kürzel oder der Name ist schon vergeben.',
    });
  });

  it('takes the profile as typed: the tag in upper case, all trimmed, nothing given empty', () => {
    expect(
      typedProfile({ tag: ' ab1 ', name: ' Die Abc ', description: ' T \n' }),
    ).toEqual({ tag: 'AB1', name: 'Die Abc', description: 'T' });
    expect(
      typedProfile({ tag: undefined, name: null, description: undefined }),
    ).toEqual({ tag: '', name: '', description: '' });
  });

  it('refuses a too long tag, name and text instead of cutting them', () => {
    const ok = { tag: 'ABC', name: 'Die Abc', description: '' };
    expect(profileError({ ...ok, tag: 'ABCDEFGHI' }, false)).toBe('tag');
    expect(profileError({ ...ok, name: 'x'.repeat(33) }, false)).toBe('name');
    expect(
      profileError(
        { ...ok, description: 'x'.repeat(MAX_GUILD_TEXT + 1) },
        false,
      ),
    ).toBe('text');
    expect(profileError(ok, false)).toBeNull();
  });
});
