// A value of an admin form as a whole number (#524, #536; owner, 2026-11-30):
// one check for the settings of the automation check and of the tab
// „Universum“, so the two cannot drift apart. Its own module without
// imports, so both settings modules take it without a cycle.

/**
 * A value of the form as a whole number: a number, or a text of digits with
 * an optional minus (blanks around it allowed); anything else, an empty
 * field above all, is no number (NaN), which the range check refuses.
 * `Number` alone would read an empty or blank text and null as 0, and „1e1“
 * or „0x1“ as numbers.
 */
export const wholeOf = (raw: unknown): number => {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) return Number(raw);
  return Number.NaN;
};
