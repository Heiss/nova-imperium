// The length of a text as a person counts it (#581; owner, 2026-12-02,
// option 2): grapheme clusters, not UTF-16 units. A name of 11 emoji is 11
// characters, a letter with combining marks and a joined emoji sequence
// (a family) is one. The server and the browser count with this one function,
// after `clean` (src/core/clean-text.ts) in both.
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The number of grapheme clusters of a text. */
export function graphemeCount(text: string): number {
  return Array.from(SEGMENTER.segment(text)).length;
}
