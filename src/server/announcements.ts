// The admin's server messages („Servernachricht“) and the names in them
// (#578, owner via #590): the admin types free text, so a player's name in it
// is no id the deletion of an account could find. The deletion rewrites the
// name instead, in every stored server message and its waiting push.
import type { Db } from './db/database.ts';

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

/**
 * `text` with every whole-word, case-sensitive `name` replaced by
 * „Gelöschter Spieler“ [V]: „Anna“ goes in „Anna, Bert“, stays in „Annabell“
 * and „anna“.
 */
export function withoutName(text: string, name: string): string {
  if (!name) return text;
  let out = '';
  let from = 0;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const end = at + name.length;
    if (at < from || joins(text[at - 1]) || joins(text[end])) continue;
    out += text.slice(from, at) + DELETED_PLAYER;
    from = end;
  }
  return out + text.slice(from);
}

/**
 * Takes `name` out of every stored server message and every push of one
 * still waiting, inside the deletion's transaction (`removeAccount`).
 */
export function forgetNameInAnnouncements(db: Db, name: string): void {
  const reports = db
    .prepare(
      `SELECT id, user_id AS user, body FROM reports
       WHERE type = 'info' AND title = ? AND instr(body, ?) > 0`,
    )
    // The body is JSON: a name with `"` or a backslash stands in it escaped.
    .all(ANNOUNCEMENT_TITLE, JSON.stringify(name).slice(1, -1)) as {
    id: string;
    user: string;
    body: string;
  }[];
  const report = db.prepare(
    'UPDATE reports SET body = ? WHERE id = ? AND user_id = ?',
  );
  for (const row of reports) {
    const body = JSON.parse(row.body) as { text?: unknown };
    if (typeof body.text !== 'string') continue;
    const text = withoutName(body.text, name);
    if (text !== body.text)
      report.run(JSON.stringify({ ...body, text }), row.id, row.user);
  }
  const jobs = db
    .prepare(
      'SELECT rowid AS row, body FROM push_jobs WHERE topic = ? AND instr(body, ?) > 0',
    )
    .all(ANNOUNCEMENT_TOPIC, name) as { row: number; body: string }[];
  const job = db.prepare('UPDATE push_jobs SET body = ? WHERE rowid = ?');
  for (const row of jobs) {
    const body = withoutName(row.body, name);
    if (body !== row.body) job.run(body, row.row);
  }
}
