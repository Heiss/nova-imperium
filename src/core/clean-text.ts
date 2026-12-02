// The text the server and the client both clean before they ask a limit
// (#581, review of #663): the client must reach the verdict of the server for
// what is typed, so the cleaning lives in the core and both call it.
// What no text keeps (#618): the C0 and C1 controls, the
// bidirectional overrides, isolates and marks (they reverse the display of
// what follows), the zero-width and invisible characters and the soft hyphen
// (they hide a difference between two names) and the line and paragraph
// separators (a name is one line).
// The class (inside `[]`) of what no text keeps besides the C0 controls: the
// C1 controls, the soft hyphen, the zero-width, directional and separator
// characters. The error log takes it too (`UNSEEN`, #626): one place.
const UNSEEN_CLASS =
  '\\u007f-\\u009f\\u00ad\\u200b-\\u200f\\u2028-\\u202e\\u2060\\u2066-\\u2069\\ufeff';
const CONTROL = new RegExp(`[\\u0000-\\u001f${UNSEEN_CLASS}]`, 'g');
/**
 * The characters no text keeps besides the C0 controls, for a text that treats
 * those on its own (the error log, #626). Only for `String.replace`: the flag
 * `g` makes `test` and `exec` carry `lastIndex` from one call to the next.
 */
export const UNSEEN = new RegExp(`[${UNSEEN_CLASS}]`, 'g');
/** A text without control, bidirectional and invisible characters, trimmed. */
export const clean = (value: unknown): string =>
  String(value ?? '')
    .replace(CONTROL, '')
    .trim();
