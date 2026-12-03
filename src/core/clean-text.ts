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
// The zero-width joiner is the one exception (#581): between two pictographs
// (a skin tone or the variation selector may stand before it) it makes one
// emoji of them, a family or a person with a profession, and cutting it would
// split that emoji into several characters. Anywhere else it is removed.
const JOINER = '\u200d';
const PICTOGRAPH_BEFORE =
  /(?:\p{Extended_Pictographic}|\p{Emoji_Modifier})\ufe0f?$/u;
const PICTOGRAPH_AFTER = /^\p{Extended_Pictographic}/u;
/** Whether the joiner at `offset` of the text sits between two pictographs. */
const joinsEmoji = (text: string, offset: number): boolean =>
  PICTOGRAPH_BEFORE.test(text.slice(Math.max(0, offset - 4), offset)) &&
  PICTOGRAPH_AFTER.test(text.slice(offset + 1, offset + 3));
/**
 * A text without the zero-width joiner, to compare two names (review of #663):
 * accounts made before `clean` kept the joiner have names without it, so a
 * name typed with it must find them, and two names that differ by it alone are
 * one name.
 */
export const withoutJoiner = (text: string): string =>
  text.replaceAll(JOINER, '');

/**
 * A text without control, bidirectional and invisible characters, trimmed;
 * the joiner inside an emoji sequence stays. The limits count after this.
 */
export const clean = (value: unknown): string =>
  String(value ?? '')
    .replace(CONTROL, (match, offset: number, text: string) =>
      match === JOINER && joinsEmoji(text, offset) ? match : '',
    )
    .trim();
