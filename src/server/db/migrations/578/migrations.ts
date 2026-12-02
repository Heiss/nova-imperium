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
//   the players a battle or spy report shows apart: the names in `held` and
//                         `attackers` (the owners of held fleets, the other
//                         attackers of a union)
//   „Einladung zum Verbandsangriff [g:s:p]“
//                         the inviter, the name at the start of the text
//   „Wache unterwegs“, „Wache eingetroffen“, „Wache weggeschickt“
//                         the owner of the hold (the host for the last), the
//                         name at the start of the text
// (extended after the review of #590: a test over every report a test writes
// asks the backfill for the players it names, test-helpers.ts)
import type { Migration } from '../../migration-files.ts';

/** The recipient and the account named `name`, as a JSON array; NULL when nobody has the name. */
const NAMED = (name: string): string => `(
  SELECT json_array(r.user_id, u.id) FROM users u WHERE u.name = ${name}
)`;

/** The text of a report up to the marker: the name a report starts with. */
const BEFORE = (marker: string): string =>
  `substr(json_extract(r.body, '$.text'), 1, instr(json_extract(r.body, '$.text'), '${marker}') - 1)`;

/** The participants of an info report whose title starts with `title` and whose text starts with a name before `marker`. */
const BY_TEXT = (title: string, marker: string): string => `
    UPDATE reports AS r SET body = json_set(body, '$.participants', json(${NAMED(BEFORE(marker))}))
    WHERE json_valid(body) AND json_type(body, '$.participants') IS NULL AND type = 'info'
      AND title LIKE '${title} [%]'
      AND instr(json_extract(body, '$.text'), '${marker}') > 1
      AND ${NAMED(BEFORE(marker))} IS NOT NULL;
`;

const migrations: Migration[] = [
  {
    id: '20261201T0800-report-participants',
    ['sql']: `
    UPDATE reports AS r SET body = json_set(body, '$.participants', json((
      SELECT json_group_array(DISTINCT id) FROM (
        SELECT r.user_id AS id
        UNION SELECT u.id FROM users u
          WHERE u.name IN (json_extract(r.body, '$.attName'), json_extract(r.body, '$.defName'))
        UNION SELECT u.id FROM users u
          WHERE u.name IN (SELECT json_extract(h.value, '$.name') FROM json_each(r.body, '$.held') h)
        UNION SELECT u.id FROM users u
          WHERE u.name IN (SELECT json_extract(a.value, '$.name') FROM json_each(r.body, '$.attackers') a)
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
    ${BY_TEXT('Einladung zum Verbandsangriff', ' lädt dich zu einem Verbandsangriff auf ')}
    ${BY_TEXT('Wache unterwegs', ' schickt eine Wache zu ')}
    ${BY_TEXT('Wache eingetroffen', ' hält mit einer Flotte Wache bei ')}
    ${BY_TEXT('Wache weggeschickt', ' hat deine Wache bei ')}
    `,
  },
];

export default migrations;
