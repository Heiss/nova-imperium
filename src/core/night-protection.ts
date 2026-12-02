import { switchSetting } from './live-switch.ts';
import { missionRules } from './missions.ts';
import type { RoundSetting } from './round.ts';

export const roundHeading = 'Nachtruhe';

const TIME_ZONE = 'Europe/Berlin';
const hourOf = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});
const timeLabel = (hour: number): string =>
  `${String(hour).padStart(2, '0')}:00`;
const hours = Array.from({ length: 24 }, (_, value) => ({
  value,
  label: timeLabel(value),
}));

/** The switch of the night protection (#579, switchSetting). */
const nightSwitch = switchSetting({
  key: 'roundNightProtectionOn',
  name: 'nightProtectionOn',
  label: 'Nachtruhe aktiviert',
  order: 540,
  def: 0,
  blocks: [{ in: 'view:fleet', part: 'the row Nachtruhe' }],
  explain: {
    text: 'Sperrt neue Sturmangriffe, Verbandsangriffe, Mondbrüche, Auspex-Erkundungen und Orbitalraketen mit Ankunft in der Nachtruhe. Friedliche Flüge und bereits gestartete Angriffe laufen weiter.',
  },
});

export const roundSettings = [
  nightSwitch.setting,
  {
    kind: 'number',
    key: 'roundNightProtectionStart',
    name: 'nightProtectionStart',
    label: 'Nachtruhe beginnt um',
    order: 550,
    min: 0,
    max: 23,
    def: 0,
    choices: hours,
    live: true,
    explain: {
      text: 'Ab dieser Uhrzeit sind Ankünfte gesperrt. Es gilt die Zeit in Berlin, auch bei Sommerzeit.',
    },
  },
  {
    kind: 'number',
    key: 'roundNightProtectionEnd',
    name: 'nightProtectionEnd',
    label: 'Nachtruhe endet um',
    order: 560,
    min: 0,
    max: 23,
    def: 7,
    choices: hours,
    live: true,
    agrees: (value, round) =>
      round.roundNightProtectionOn === 0 ||
      value !== round.roundNightProtectionStart,
    refusal: 'Beginn und Ende der aktiven Nachtruhe müssen verschieden sein.',
    explain: {
      text: 'Ab dieser Uhrzeit sind Ankünfte wieder erlaubt. Liegt das Ende vor dem Beginn, läuft die Nachtruhe über Mitternacht.',
    },
  },
] as const satisfies readonly RoundSetting[];

interface NightProtection {
  nightProtectionOn: number;
  nightProtectionStart: number;
  nightProtectionEnd: number;
}

/**
 * The row „Nachtruhe“ of the fleet form (#579; owner, 2026-12-01: the hours
 * in which no attack may arrive): the hours as the refusal below names
 * them; switched off, the row is not there. No new sentence: the label and
 * the hours are words of the heading and of the refusal.
 */
export const nightNote = (round: NightProtection): string | null =>
  nightSwitch.isOn(round)
    ? `von ${timeLabel(round.nightProtectionStart)} bis ${timeLabel(round.nightProtectionEnd)} Uhr (Europe/Berlin)`
    : null;

/** Guard new hostile orders by the intended impact time in Berlin. */
export function nightAttackRefusal(
  round: NightProtection,
  mission: string,
  arrival: number,
): string | null {
  if (!nightSwitch.isOn(round)) return null;
  const target = missionRules(mission)?.target;
  if (target !== 'foreign' && target !== 'foreignMoon') return null;
  const date = new Date(arrival);
  if (Number.isNaN(date.getTime())) return 'Ungültige Ankunftszeit.';
  const hour = Number(hourOf.format(date));
  const { nightProtectionStart: start, nightProtectionEnd: end } = round;
  const blocked =
    start <= end ? hour >= start && hour < end : hour >= start || hour < end;
  return blocked
    ? `Nachtruhe von ${timeLabel(start)} bis ${timeLabel(end)} Uhr (Europe/Berlin). In dieser Zeit darf der Angriff nicht ankommen.`
    : null;
}
