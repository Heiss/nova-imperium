// The explanation of a setting of the admin panel (#358): its text and its
// table, from the registry entry of the setting (src/core/admin-explain.ts)
// and the universe and round of the state. Only the admin reads it; it is no
// part of the players' Lexicanum.
import { zoneNote } from '../../core/night-protection-texts.ts';
import {
  explainedSettings,
  explainTable,
  OWN_LABEL,
  ownRefused,
  ownValue,
  type Explained,
} from '../../core/admin-explain.ts';
import type { GameState } from './types.ts';

/** The id of the side panel of the explanations. */
export const EXPLAIN_PANEL_ID = 'admin-explain-panel';

/**
 * The id of the „?“ of a setting, which gets the focus back when the panel
 * closes: `u` in the tab „Universum“, `r` in the dialog „Neue Runde“, which
 * can both be on the page.
 */
export const explainButtonId = (key: string, place: 'u' | 'r'): string =>
  `axq${place}_${key}`;

/**
 * Whether the „?“ `opener` stands at `place`: the panel of the tab
 * „Universum“ and the panel inside the dialog „Neue Runde“ each show only
 * what was opened there (PR #471).
 */
export const openedAt = (opener: string | null, place: 'u' | 'r'): boolean =>
  opener?.startsWith(explainButtonId('', place)) === true;

/** The id of the field „Eigener Wert“ and of its refusal (#358, part 2). */
export const OWN_FIELD_ID = 'axp-own';

/**
 * What the field „Eigener Wert“ holds after an input (PR #476): its value,
 * or, for a text the number field cannot read (`badInput`: „1e“, „1,5“, a
 * lone „-“, where its value is empty), a text that is no number, so the
 * range is refused instead of the field taken for empty.
 */
export const typedOf = (field: {
  value: string;
  validity: { badInput: boolean };
}): string => (field.validity.badInput ? UNREADABLE : field.value);

/** The value of an input the number field cannot read. */
export const UNREADABLE = '?';

/** The field „Eigener Wert“ of a setting with a formula behind it (#358, part 2). */
interface OwnField {
  label: string;
  min: number;
  max: number;
  step: number;
  /** Why the typed value adds no column, or adds one of none; else null. */
  error: string | null;
}

/** What the panel shows of a setting. */
export interface ExplainPage {
  key: string;
  label: string;
  text: string;
  /** The line naming the time zone the hours of a night-protection setting hold in (#519), else null. */
  zone: string | null;
  table: { head: string[]; rows: string[][] } | null;
  /** The field for a value of the admin's own, while the table is shown. */
  own: OwnField | null;
}

let settings: readonly Explained[] | null = null;
const all = (): readonly Explained[] => (settings ??= explainedSettings());

/**
 * The explanation of the setting stored under `key`, or null for none; with
 * `typed`, the value the admin typed into „Eigener Wert“ (#358, part 2), a
 * column more when it is a value of the setting.
 */
export function explainPage(
  key: string,
  s: Pick<GameState, 'cfg' | 'round' | 'timeZone'>,
  typed = '',
): ExplainPage | null {
  const setting = all().find((x) => x.key === key);
  if (!setting?.explain) return null;
  const own = ownValue(setting, typed);
  const value = own && 'value' in own ? own.value : undefined;
  const table = explainTable(setting, s.cfg, s.round, undefined, value);
  return {
    key,
    label: setting.label,
    text: setting.explain.text,
    zone: zoneLine(key, s.timeZone),
    table: table && {
      head: table.head,
      rows: table.rows.map((r) => r.cells.map(String)),
    },
    own: table && setting.explain.own ? ownField(setting, s, own) : null,
  };
}

/** The line naming the zone of a night-protection setting, else null (#519). */
const zoneLine = (setting: string, zone: string | undefined): string | null =>
  setting.startsWith('roundNightProtection') && zone ? zoneNote(zone) : null;

/** The field „Eigener Wert“ of `setting`, with why its typed value adds no column, or one of none. */
function ownField(
  setting: Explained,
  s: Pick<GameState, 'cfg' | 'round'>,
  own: ReturnType<typeof ownValue>,
): OwnField {
  return {
    label: OWN_LABEL,
    min: setting.min!,
    max: setting.max!,
    step: setting.step ?? 1,
    error: !own
      ? null
      : 'error' in own
        ? own.error
        : ownRefused(setting, s.cfg, s.round, own.value),
  };
}
