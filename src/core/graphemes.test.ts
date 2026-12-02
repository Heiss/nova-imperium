// The length of a text as a person counts it (#581, owner option 2).
import { describe, expect, it } from 'vitest';
import { graphemeCount } from './graphemes.ts';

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
