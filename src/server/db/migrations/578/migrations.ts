// The migrations of #578. The list may hold more than one; each migration is
// never changed once it is on main and has its upgrade test
// src/server/db/upgrades/<id>.test.ts.
//
// 20261201T0800-report-participants: the deletion of an account finds the
// reports of other players that name it only by their `participants`
// (owner, 2026-12-01). The reports stored before get theirs once, from what
// the deletion matched until then ([V]): the recipient and the players the
// known titles and fields name, by their name or their planet at the time of
// the migration. A report that matches none of them, or whose body is no
// JSON, stays as it is.
//   battle reports        `attName` and `defName`
//   „Lieferung von X“     the sender of a delivery
//   „Auspex-Aktivität“, „Spionageaktivität“
//                         „Eine fremde Flotte von X [“ at the start of the text
//   „Feindkontakt! … wird von X angegriffen“ (the missile report)
//   „Transport erreicht [g:s:p]“
//                         the owner of the planet at those coordinates
import type { Migration } from '../../migration-files.ts';

/** The recipient and the account named `name`, as a JSON array; NULL when nobody has the name. */
const NAMED = (name: string): string => `(
  SELECT json_array(r.user_id, u.id) FROM users u WHERE u.name = ${name}
)`;

const migrations: Migration[] = [
  {
    id: '20261201T0800-report-participants',
    sql: `
    UPDATE reports AS r SET body = json_set(body, '$.participants', json((
      SELECT json_group_array(DISTINCT id) FROM (
        SELECT r.user_id AS id
        UNION SELECT u.id FROM users u
          WHERE u.name IN (json_extract(r.body, '$.attName'), json_extract(r.body, '$.defName'))
      )
    )))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL
      AND (json_extract(body, '$.attName') IS NOT NULL OR json_extract(body, '$.defName') IS NOT NULL);

    UPDATE reports AS r SET body = json_set(body, '$.participants', json(${NAMED('substr(r.title, 15)')}))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL AND type = 'info'
      AND title LIKE 'Lieferung von %'
      AND ${NAMED('substr(r.title, 15)')} IS NOT NULL;

    UPDATE reports AS r SET body = json_set(body, '$.participants', json(${NAMED(
      "substr(json_extract(r.body, '$.text'), 24, instr(json_extract(r.body, '$.text'), ' [') - 24)",
    )}))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL AND type = 'info'
      AND title IN ('Auspex-Aktivität', 'Spionageaktivität')
      AND instr(json_extract(body, '$.text'), 'Eine fremde Flotte von ') = 1
      AND ${NAMED(
        "substr(json_extract(r.body, '$.text'), 24, instr(json_extract(r.body, '$.text'), ' [') - 24)",
      )} IS NOT NULL;

    UPDATE reports AS r SET body = json_set(body, '$.participants', json(${NAMED(
      "substr(r.title, instr(r.title, ' wird von ') + 10, length(r.title) - instr(r.title, ' wird von ') - 21)",
    )}))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL AND type = 'info'
      AND title LIKE 'Feindkontakt! % wird von % angegriffen'
      AND ${NAMED(
        "substr(r.title, instr(r.title, ' wird von ') + 10, length(r.title) - instr(r.title, ' wird von ') - 21)",
      )} IS NOT NULL;

    UPDATE reports AS r SET body = json_set(body, '$.participants', json((
      SELECT json_array(r.user_id, p.owner) FROM planets p
      WHERE '[' || p.g || ':' || p.s || ':' || p.p || ']' = substr(r.title, 20)
      ORDER BY p.kind = 'moon' LIMIT 1
    )))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL AND type = 'info'
      AND title LIKE 'Transport erreicht [%]'
      AND EXISTS (SELECT 1 FROM planets p
        WHERE '[' || p.g || ':' || p.s || ':' || p.p || ']' = substr(r.title, 20));
    `,
  },
];

export default migrations;
