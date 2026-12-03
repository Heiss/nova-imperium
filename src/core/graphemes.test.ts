// The length of a text as a person counts it (#581, owner option 2).
import { describe, expect, it, vi } from 'vitest';
import {
  graphemeCount,
  MAX_UNITS_PER_GRAPHEME,
  overGraphemes,
} from './graphemes.ts';

describe('the length of a text in grapheme clusters (#581)', () => {
  it('counts plain characters one by one', () => {
    expect(graphemeCount('')).toBe(0);
    expect(graphemeCount('Anna')).toBe(4);
  });

  it('counts an emoji outside the basic plane once, not as two UTF-16 units', () => {
    expect('\u{1F600}'.length).toBe(2);
    expect(graphemeCount('\u{1F600}'.repeat(11))).toBe(11);
  });

  it('counts a base with combining marks once', () => {
    expect(graphemeCount('é')).toBe(1);
    expect(graphemeCount('ạ̀')).toBe(1);
  });

  it('counts a joined sequence, a skin tone and a flag once', () => {
    expect(graphemeCount('\u{1F468}\u200d\u{1F469}\u200d\u{1F467}')).toBe(1);
    expect(graphemeCount('\u{1F468}\u{1F3FD}\u200d\u{1F4BB}')).toBe(1);
    expect(graphemeCount('\u{1F1E9}\u{1F1EA}')).toBe(1);
  });
});

/** The longest RGI emoji sequence: a couple kissing, both with a skin tone (15 UTF-16 units). */
const KISS =
  '\u{1F469}\u{1F3FD}\u200d\u2764\uFE0F\u200d\u{1F48B}\u200d\u{1F468}\u{1F3FF}';

describe('the limit before the text is segmented (#581, review of #663)', () => {
  it('derives the units of a grapheme from the longest emoji sequence', () => {
    expect(KISS.length).toBe(15);
    expect(graphemeCount(KISS)).toBe(1);
    expect(MAX_UNITS_PER_GRAPHEME).toBe(KISS.length);
  });

  it('takes the longest emoji at every place of the name, refuses one more', () => {
    expect(overGraphemes(KISS.repeat(20), 20)).toBe(false);
    expect(overGraphemes(KISS.repeat(21), 20)).toBe(true);
    expect(overGraphemes('x'.repeat(21), 20)).toBe(true);
    expect(overGraphemes('x'.repeat(20), 20)).toBe(false);
  });

  it('refuses a flood of combining marks and of joiners as too long', () => {
    expect(graphemeCount('ab' + '\u0301'.repeat(30000))).toBe(2);
    expect(overGraphemes('ab' + '\u0301'.repeat(30000), 20)).toBe(true);
    expect(overGraphemes('\u{1F468}\u200d'.repeat(10000), 20)).toBe(true);
  });

  it('does not segment a text over the limit', () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    expect(overGraphemes('x'.repeat(65536), 20)).toBe(true);
    expect(segment).not.toHaveBeenCalled();
    segment.mockRestore();
  });
});
