// The admin's server messages („Servernachricht“) and the names in them
// (#578, owner via #590): the admin types free text, so a player's name in it
// is no id the deletion of an account could find. The deletion rewrites the
// name instead, in every stored server message and its waiting push.
import type { Db } from './db/database.ts';
import { isPlain, type Plain, readRows } from './db/typed-rows.ts';
import { nameKey } from './name-key.ts';

/** The title of every report of a server message. */
export const ANNOUNCEMENT_TITLE = 'Servernachricht';

/** The topic of the push of a server message. */
export const ANNOUNCEMENT_TOPIC = 'announcement';

/** What the name of a deleted account becomes in a server message [V]. */
export const DELETED_PLAYER = 'Gelöschter Spieler';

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
  const key = nameKey(name);
  if (!key) return text;
  const clusters = [...text.matchAll(CLUSTER)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    key: nameKey(m[0]),
  }));
  const startsAt = new Map<number, (typeof clusters)[number]>();
  const endsAt = new Map<number, (typeof clusters)[number]>();
  let length = 0;
  for (const c of clusters) {
    // A cluster that folds to nothing (a hidden character) starts where the
    // next one does, which takes the place in the map.
    startsAt.set(length, c);
    length += c.key.length;
    if (c.key) endsAt.set(length, c);
  }
  const folded = clusters.map((c) => c.key).join('');
  let out = '';
  let from = 0;
  for (
    let at = folded.indexOf(key);
    at >= 0;
    at = folded.indexOf(key, at + 1)
  ) {
    const first = startsAt.get(at);
    const last = endsAt.get(at + key.length);
    if (first === undefined || last === undefined) continue;
    const [start, end] = [first.from, last.to];
    if (start < from || joins(text[start - 1]) || joins(text[end])) continue;
    out += text.slice(from, start) + DELETED_PLAYER;
    from = end;
  }
  return out + text.slice(from);
}

/**
 * Takes `name` out of every stored server message and every push of one
 * still waiting, inside the deletion's transaction (`removeAccount`).
 */
export function forgetNameInAnnouncements(db: Db, name: string): void {
  const key = nameKey(name);
  // The name may stand in any case, so the rows are not picked by a text
  // search of the database (which folds ASCII only): every server message is
  // read, and only a text that holds the key of the name is matched closely.
  const mentions = (text: string): boolean => nameKey(text).includes(key);
  const reports = readRows(
    db
      .prepare(
        "SELECT id, user_id AS user, body FROM reports WHERE type = 'info' AND title = ?",
      )
      .all(ANNOUNCEMENT_TITLE),
    readReport,
  );
  const report = db.prepare(
    'UPDATE reports SET body = ? WHERE id = ? AND user_id = ?',
  );
  for (const row of reports) {
    const body: unknown = JSON.parse(row.body);
    if (!isPlain(body) || typeof body.text !== 'string' || !mentions(body.text))
      continue;
    const text = withoutName(body.text, name);
    if (text !== body.text)
      report.run(JSON.stringify({ ...body, text }), row.id, row.user);
  }
  const jobs = readRows(
    db
      .prepare('SELECT rowid AS row, body FROM push_jobs WHERE topic = ?')
      .all(ANNOUNCEMENT_TOPIC),
    readJob,
  );
  const job = db.prepare('UPDATE push_jobs SET body = ? WHERE rowid = ?');
  for (const row of jobs) {
    const body = withoutName(row.body, name);
    if (body !== row.body) job.run(body, row.row);
  }
}

/** A stored server message as the sweep reads it. */
const readReport = (
  r: Plain,
): { id: string; user: string; body: string } | null =>
  typeof r.id === 'string' &&
  typeof r.user === 'string' &&
  typeof r.body === 'string'
    ? { id: r.id, user: r.user, body: r.body }
    : null;

/** A waiting push of a server message as the sweep reads it. */
const readJob = (r: Plain): { row: number; body: string } | null =>
  typeof r.row === 'number' && typeof r.body === 'string'
    ? { row: r.row, body: r.body }
    : null;
