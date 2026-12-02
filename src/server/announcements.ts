// The admin's server messages („Servernachricht“) and the names in them
// (#578, owner via #590): the admin types free text, so a player's name in it
// is no id the deletion of an account could find. The deletion rewrites the
// name instead, in every stored server message and its waiting push.
import { DELETED_PLAYER } from '../core/round-report.ts';
import type { Announcements } from './db/repos/announcements.ts';
import { isPlain } from './db/typed-rows.ts';
import { nameKey } from './name-key.ts';

/** The title of every report of a server message. */
export const ANNOUNCEMENT_TITLE = 'Servernachricht';

/** The topic of the push of a server message. */
export const ANNOUNCEMENT_TOPIC = 'announcement';

/** A letter, a digit or `_`: what continues a word. */
const WORD = /[\p{L}\p{N}_]/u;

const joins = (char: string | undefined): boolean =>
  char !== undefined && WORD.test(char);

/** A letter with the marks that belong to it (marks with no letter before them belong to no name). */
const CLUSTER = /\P{M}\p{M}*/gu;

/**
 * `text` with every whole-word `name` replaced by „Gelöschter Spieler“ [V]:
 * „Anna“ goes in „Anna, Bert“, stays in „Annabell“. A name is found by the
 * rule that makes two names one name (`nameKey`, #618), so „anna“ and „ANNA“
 * go too when „Anna“ is deleted [V], as „STRASSE“ for „Straße“. The text is
 * read in clusters (a letter and its marks), each folded by itself, so a
 * match maps back to the letters of the text.
 */
export function withoutName(text: string, name: string): string {
  const label = nameKey(name);
  if (!label) return text;
  const clusters = [...text.matchAll(CLUSTER)].map((member) => ({
    from: member.index,
    until: member.index + member[0].length,
    letters: nameKey(member[0]),
  }));
  const startsAt = new Map<number, (typeof clusters)[number]>();
  const endsAt = new Map<number, (typeof clusters)[number]>();
  let length = 0;
  for (const entry of clusters) {
    // A cluster that folds to nothing (a hidden character) starts where the
    // next one does, which takes the place in the map.
    startsAt.set(length, entry);
    length += entry.letters.length;
    if (entry.letters) endsAt.set(length, entry);
  }
  const folded = clusters.map((entry) => entry.letters).join('');
  let result = '';
  let from = 0;
  for (
    let moment = folded.indexOf(label);
    moment >= 0;
    moment = folded.indexOf(label, moment + 1)
  ) {
    const first = startsAt.get(moment);
    const last = endsAt.get(moment + label.length);
    if (first === undefined || last === undefined) continue;
    const [start, finish] = [first.from, last.until];
    if (start < from || joins(text[start - 1]) || joins(text[finish])) continue;
    result += text.slice(from, start) + DELETED_PLAYER;
    from = finish;
  }
  return result + text.slice(from);
}

/**
 * Takes `name` out of every stored server message and every push of one
 * still waiting, inside the deletion's transaction (`removeAccount`).
 */
export function forgetNameInAnnouncements(
  rows: Announcements,
  name: string,
): void {
  const label = nameKey(name);
  // The name may stand in any case, so the rows are not picked by a text
  // search of the database (which folds ASCII only): every server message is
  // read, and only a text that holds the key of the name is matched closely.
  const mentions = (text: string): boolean => nameKey(text).includes(label);
  for (const record of rows.messages(ANNOUNCEMENT_TITLE)) {
    const body: unknown = JSON.parse(record.body);
    if (!isPlain(body) || typeof body.text !== 'string' || !mentions(body.text))
      continue;
    const text = withoutName(body.text, name);
    if (text !== body.text)
      rows.setMessage(
        record.user,
        record.id,
        JSON.stringify({ ...body, text }),
      );
  }
  for (const record of rows.pushes(ANNOUNCEMENT_TOPIC)) {
    const body = withoutName(record.body, name);
    if (body !== record.body) rows.setPush(record.entry, body);
  }
}
