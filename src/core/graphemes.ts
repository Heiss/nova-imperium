// The length of a text as a person counts it (#581; owner, 2026-12-02,
// option 2): grapheme clusters, not UTF-16 units. A name of 11 emoji is 11
// characters, a letter with combining marks and a joined emoji sequence
// (a family) is one. The server and the browser count with this one function,
// after `clean` (src/core/clean-text.ts) in both.
//
// A grapheme has no length of its own: 30,000 combining marks on a letter or
// a chain of joined emoji are one grapheme. A limit on the grapheme count alone
// would take them, and segmenting a text of 64 KB takes time on every request
// that carries a name. So the text is first held to a length in UTF-16 units
// that `limit` graphemes of the longest kind can fill (review of #663).
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * The most UTF-16 units one grapheme of a name may take [V]: the longest
 * emoji sequence of the Unicode set RGI (recommended for general interchange)
 * is a couple kissing with a skin tone on each (U+1F469 U+1F3FD, joiner,
 * U+2764 U+FE0F, joiner, U+1F48B, joiner, U+1F468 U+1F3FF): 4 + 1 + 2 + 1 + 2
 * + 1 + 4 = 15 units. The next longest, a flag of a region of England, takes
 * 14. A letter with more than 14 marks is no name; it is refused with a text
 * that is too long.
 */
export const MAX_UNITS_PER_GRAPHEME = 15;

/** The number of grapheme clusters of a text. */
export function graphemeCount(text: string): number {
  return Array.from(SEGMENTER.segment(text)).length;
}

/**
 * Whether a text has more than `limit` grapheme clusters. A text longer than
 * `limit` graphemes of the longest kind has too many, and is not segmented.
 */
export function overGraphemes(text: string, limit: number): boolean {
  return (
    text.length > limit * MAX_UNITS_PER_GRAPHEME || graphemeCount(text) > limit
  );
}
