import { switchSetting } from './live-switch.ts';
import { missionRules } from './missions.ts';
import type { RoundSetting } from './round.ts';

export const roundHeading = 'Nachtruhe';

/** The zone that holds without a `TZ` of the server (#519, owner, 2026-11-30). */
export const DEFAULT_ZONE = 'UTC';

const formats = new Map<string, Intl.DateTimeFormat>();

/** The hour (0 to 23) of `date` on the wall clock of `zone`, also across a change of daylight saving time. */
export function hourIn(zone: string, date: Date): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formats.set(zone, format);
  }
  return Number(format.format(date));
}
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
  blocks: [
    {
      in: 'action:send',
      part: 'the refusal of a hostile order that arrives in the night',
    },
  ],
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
      text: 'Ab dieser Uhrzeit sind Ankünfte gesperrt. Es gilt die Zeitzone des Servers (`TZ`, ohne Angabe UTC), auch bei Sommerzeit; sie steht unter der Erklärung.',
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

/** Guard new hostile orders by the intended impact time in the time zone of the server (#519). */
export function nightAttackRefusal(
  round: NightProtection,
  mission: string,
  arrival: number,
  zone: string,
): string | null {
  if (!nightSwitch.isOn(round)) return null;
  const target = missionRules(mission)?.target;
  if (target !== 'foreign' && target !== 'foreignMoon') return null;
  const date = new Date(arrival);
  if (Number.isNaN(date.getTime())) return 'Ungültige Ankunftszeit.';
  const hour = hourIn(zone, date);
  const { nightProtectionStart: start, nightProtectionEnd: end } = round;
  const blocked =
    start <= end ? hour >= start && hour < end : hour >= start || hour < end;
  return blocked
    ? `Nachtruhe von ${timeLabel(start)} bis ${timeLabel(end)} Uhr (${zone}). In dieser Zeit darf der Angriff nicht ankommen.`
    : null;
}
