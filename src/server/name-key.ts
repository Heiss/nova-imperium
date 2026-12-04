// When two names are the same name (#618): the unique index of `users.name`
// folds ASCII case only, so „Émile“ and „émile“, „Straße“ and „STRASSE“, or a
// name in full-width letters would all pass as new names. The key below is
// what two names must differ by: Unicode compatibility form (NFKC), the
// invisible characters of `clean` removed (and the joiner of emoji, which `clean`
// keeps inside a sequence: older names have none), lower and then upper case
// (full case folding: „ß“ and „ẞ“ are „ss“, a final „ς“ is „σ“). A look-alike
// of another script (Cyrillic „а“ for Latin „a“) still differs [V]: that needs
// a table of confusables, which is not built.
import { withoutJoiner } from '../core/clean-text.ts';
import { clean } from './game/context.ts';

/** The key two names of one player share. */
export const nameKey = (name: string): string =>
  withoutJoiner(clean(name.normalize('NFKC')))
    .toLowerCase()
    .toUpperCase()
    .normalize('NFKC');

/** Whether `name` is the name of one of `players`, by `nameKey`. */
export function nameTaken(
  players: readonly { name: string }[],
  name: string,
): boolean {
  const key = nameKey(name);
  return players.some((p) => nameKey(p.name) === key);
}

/** A name as one line a terminal shows as it is: the characters `clean` drops as `\u{…}`. */
export const shown = (name: string): string =>
  [...name]
    .map((c) =>
      c !== ' ' && clean(c) === ''
        ? `\\u{${c.codePointAt(0)!.toString(16)}}`
        : c,
    )
    .join('');

/**
 * What to look at in the names that exist, before the rule is enforced: the
 * names that hold characters `clean` drops (they cannot be typed any more),
 * and the groups of names that share a key. One line each, nothing changed.
 */
export function nameFindings(players: readonly { name: string }[]): string[] {
  const hidden = players
    .filter((p) => clean(p.name) !== p.name)
    .map((p) => `hidden characters: ${shown(p.name)}`);
  const groups = new Map<string, string[]>();
  for (const p of players) {
    const key = nameKey(p.name);
    groups.set(key, [...(groups.get(key) ?? []), shown(p.name)]);
  }
  const same = [...groups.values()]
    .filter((names) => names.length > 1)
    .map((names) => `same name: ${names.join(' = ')}`);
  return [...hidden, ...same];
}
