// The texts the server keeps (#618): no bidirectional override or isolate,
// no invisible character and no C1 control reaches a name or a line of text,
// where it could reverse the display of what follows or hide a difference.
import { describe, expect, it } from 'vitest';
import { clean, cleanLines, str } from './context.ts';

const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) =>
    String.fromCodePoint(from + i),
  );

/** `[hex, char]` pairs, so the title of a case names the code point. */
const named = (chars: string[]): [string, string][] =>
  chars.map((c) => [c.codePointAt(0)!.toString(16).toUpperCase(), c]);

/** The classes of #618: bidi overrides and isolates, zero-width, C1. */
const BIDI = [...range(0x202a, 0x202e), ...range(0x2066, 0x2069)];
const ZERO_WIDTH = [...range(0x200b, 0x200d), '⁠', '﻿'];
const C1 = range(0x80, 0x9f);

describe.each([
  ['a bidirectional override or isolate', BIDI],
  ['a zero-width or invisible character', ZERO_WIDTH],
  ['a C1 control', C1],
])('clean(), %s (#618)', (_name, chars) => {
  it.each(named(chars))('drops U+%s anywhere in the text', (_hex, char) => {
    expect(clean(`${char}An${char}na${char}`)).toBe('Anna');
    expect(str(`A${char}dmin`, 20)).toBe('Admin');
  });
});

describe('clean() keeps what is visible (#618)', () => {
  it('keeps letters of every script, combining marks, emoji and the plain space', () => {
    expect(clean('  Zoë Ñandú 北京 Анна 🚀 ')).toBe('Zoë Ñandú 北京 Анна 🚀');
    expect(clean('é')).toBe('é');
  });

  it('still drops the C0 controls and DEL', () => {
    expect(clean('A\u0000\u001f\u007fb')).toBe('Ab');
  });
});

describe('cleanLines() (#618)', () => {
  it.each([...BIDI, ...C1, '​', '⁠', '﻿'])(
    'drops U+%#x from a message and keeps its line breaks',
    (char) => {
      expect(cleanLines(`a${char}b\r\nc${char}d`)).toBe('ab\ncd');
    },
  );

  it('keeps the joiners that emoji and some scripts need', () => {
    const family = '👨‍👩‍👧';
    expect(cleanLines(family)).toBe(family);
    expect(cleanLines('می‌خواهم')).toBe('می‌خواهم');
  });
});
