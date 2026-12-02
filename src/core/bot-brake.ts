// The stage control and the brake of the check for automated play (#468, S1;
// owner, 2026-11-28, decisions 3, 5 and 6 and the comment on the messages).
// The stage of a player is set by the admin in the player record; a braked
// player gets a lower action limit per minute than the 120 of everyone and a
// minimum gap between two actions. The values of both brakes and the switch
// „Nachricht bei Bremse“ are server-wide settings of the admin in the tab
// „Automatisierung“: kept across rounds, untouched by a preset and by „Neue
// Runde“ (coordinator, 2026-11-28, B1).
import { rangeError } from './round.ts';

/** The stages of the check (owner, decision 3): none, checked, light or strong brake. */
export const BOT_STAGES = [
  { stage: 0, label: 'Aus' },
  { stage: 1, label: 'Prüfen' },
  { stage: 2, label: 'Prüfen + leichte Bremse' },
  { stage: 3, label: 'Prüfen + starke Bremse' },
] as const;

export type BotStage = (typeof BOT_STAGES)[number]['stage'];

/** The stage of `raw`, or null when it is no stage. */
export const stageOf = (raw: unknown): BotStage | null =>
  BOT_STAGES.find((s) => s.stage === raw)?.stage ?? null;

/** The words of a stage. */
export const stageLabel = (stage: BotStage): string => BOT_STAGES[stage].label;

/** Whether a stage brakes. */
export const brakes = (stage: BotStage): boolean => stage >= 2;

/** One server-wide setting of the tab „Automatisierung“. */
export interface BotSetting {
  key: string;
  label: string;
  min: number;
  max: number;
  def: number;
  /** The named values of an on/off switch; none for a number. */
  choices?: readonly { value: number; label: string }[];
  /** What the setting does, under its field. */
  explain: string;
}

/** The switch of the account watch (#540), off by default; the label is [V]. */
export const ACCOUNT_DETECT = 'accountDetect';

const SWITCH = [
  { value: 1, label: 'An' },
  { value: 0, label: 'Aus' },
] as const;

/**
 * The settings with their starting values [V] (the issue's examples: light
 * 30 per minute and 1 s, strong 10 per minute and 5 s; the message off by
 * default, owner, comment 4). The labels and explanations are [V].
 */
export const BOT_SETTINGS: readonly BotSetting[] = [
  {
    key: 'botLightPerMinute',
    label: 'Leichte Bremse: Aktionen je Minute',
    min: 1,
    max: 119,
    def: 30,
    explain:
      'So viele Aktionen je Minute nimmt das Spiel von einem Spieler mit leichter Bremse höchstens an; für alle anderen gelten 120.',
  },
  {
    key: 'botLightGap',
    label: 'Leichte Bremse: Mindestabstand (s)',
    min: 0,
    max: 60,
    def: 1,
    explain:
      'So viele Sekunden müssen bei leichter Bremse mindestens zwischen zwei angenommenen Aktionen liegen; 0 heißt ohne Mindestabstand.',
  },
  {
    key: 'botStrongPerMinute',
    label: 'Starke Bremse: Aktionen je Minute',
    min: 1,
    max: 119,
    def: 10,
    explain:
      'So viele Aktionen je Minute nimmt das Spiel von einem Spieler mit starker Bremse höchstens an; für alle anderen gelten 120.',
  },
  {
    key: 'botStrongGap',
    label: 'Starke Bremse: Mindestabstand (s)',
    min: 0,
    max: 60,
    def: 5,
    explain:
      'So viele Sekunden müssen bei starker Bremse mindestens zwischen zwei angenommenen Aktionen liegen; 0 heißt ohne Mindestabstand.',
  },
  {
    key: 'botBrakeMessage',
    label: 'Nachricht bei Bremse',
    min: 0,
    max: 1,
    def: 0,
    choices: SWITCH,
    explain:
      'An: Der Spieler erhält einen Bericht, wenn eine Bremse eingeschaltet wird, und eine abgelehnte Aktion nennt die Bremse. Aus: Eine abgelehnte Aktion zeigt nur den allgemeinen Hinweis auf zu viele Aktionen; nichts verrät die Bremse.',
  },
  {
    key: ACCOUNT_DETECT,
    label: 'Erkennung von Kontoteilung und Mehrfachkonten',
    min: 0,
    max: 1,
    def: 0,
    choices: SWITCH,
    explain:
      'An: Der Server speichert zu jeder Aktion nur gesalzene Prüfsummen von Adresse, Sitzung und Gerät, 30 Tage lang, und meldet Verdachtsfälle im Bereich „Mehrfachkonten“. Aus: Nichts wird gespeichert oder gemeldet.',
  },
];

/** The values of the settings by key. */
export type BotValues = Readonly<Record<string, number>>;

/** The values as stored, a missing one at its starting value. */
export const botValues = (
  stored: (key: string) => number | undefined,
): BotValues =>
  Object.fromEntries(BOT_SETTINGS.map((s) => [s.key, stored(s.key) ?? s.def]));

/**
 * A value of the form as a whole number: a number, or a text of digits with
 * an optional minus (blanks around it allowed); anything else, an empty
 * field above all, is no number. `Number` alone would read an empty or blank
 * text and null as 0, and „1e1“ or „0x1“ as numbers.
 */
const wholeOf = (raw: unknown): number => {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) return Number(raw);
  return Number.NaN;
};

/** The refusal of every value out of its range, in the order of the settings; none when all fit. */
export const botSettingsErrors = (input: Record<string, unknown>): string[] =>
  BOT_SETTINGS.flatMap((s) => {
    const value = wholeOf(input[s.key]);
    return Number.isInteger(value) && value >= s.min && value <= s.max
      ? []
      : [rangeError(s)];
  });

/** The limit of a brake: actions per minute and the minimum gap in milliseconds. */
export interface Brake {
  perMinute: number;
  gapMs: number;
}

/** The brake of a stage with the saved values; null for a stage without one. */
export function brakeOf(stage: BotStage, values: BotValues): Brake | null {
  if (!brakes(stage)) return null;
  const kind = stage === 2 ? 'Light' : 'Strong';
  return {
    perMinute: values[`bot${kind}PerMinute`]!,
    gapMs: values[`bot${kind}Gap`]! * 1000,
  };
}

/** Whether the player learns of the brake (owner, comment 4). */
export const brakeTold = (values: BotValues): boolean =>
  values.botBrakeMessage === 1;

/** The refusal of a braked action when the message is on (owner, decision 6). */
export const BRAKE_REFUSAL =
  'Dein Konto ist gebremst: Die Spielleitung prüft auffällig automatisierte Aktionen. Bitte warte kurz zwischen deinen Aktionen.';

/** The report when a brake is switched on and the message is on [V] (owner, comment 4). */
export const BRAKE_REPORT = {
  title: 'Hinweis der Spielleitung',
  text: 'Hinweis der Spielleitung: Dein Konto ist gebremst, weil Aktionen aufgefallen sind, die nach Automatisierung aussehen. Zwischen deinen Aktionen muss nun eine kurze Pause liegen. Die Spielleitung prüft das.',
} as const;
