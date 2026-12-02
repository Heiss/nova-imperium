// No literal bidirectional, invisible or C1 character in the source (#618).
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hiddenIn, hiddenInSources } from './hidden-characters.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

const CLASSES: [string, string][] = [
  ['a bidirectional override', '\u202e'],
  ['a bidirectional embedding', '\u202a'],
  ['a bidirectional isolate', '\u2066'],
  ['a bidirectional isolate end', '\u2069'],
  ['a left-to-right mark', '\u200e'],
  ['a right-to-left mark', '\u200f'],
  ['a zero-width space', '\u200b'],
  ['a zero-width non-joiner', '\u200c'],
  ['a zero-width joiner', '\u200d'],
  ['a word joiner', '\u2060'],
  ['a byte order mark', '\ufeff'],
  ['a soft hyphen', '\u00ad'],
  ['a line separator', '\u2028'],
  ['a paragraph separator', '\u2029'],
  ['a C1 control', '\u0085'],
];

describe('hiddenIn (#618)', () => {
  it.each(CLASSES)('finds %s with its line and column', (_what, char) => {
    const code = char
      .codePointAt(0)!
      .toString(16)
      .toUpperCase()
      .padStart(4, '0');
    expect(hiddenIn(`ok\nab${char}c`)).toEqual([`2:3 U+${code}`]);
  });

  it('finds every one in a line and in several lines', () => {
    expect(hiddenIn('\u200ba\u200b\nb\n\u202e')).toEqual([
      '1:1 U+200B',
      '1:3 U+200B',
      '3:1 U+202E',
    ]);
  });

  it('leaves letters of every script, accents, emoji, the plain space and the no-break space', () => {
    expect(hiddenIn('Zoë Анна 北京 🚀 a\u00a0b \u202f\n\t')).toEqual([]);
    expect(hiddenIn('')).toEqual([]);
  });
});

describe('the source files (#618)', () => {
  it('hold no hidden character, written as its escape where code needs it', () => {
    expect(hiddenInSources(ROOT)).toEqual([]);
  });
});
