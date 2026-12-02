// The stages, the brakes and the settings of #468 (S1).
import { describe, expect, it } from 'vitest';
import {
  BOT_SETTINGS,
  BOT_STAGES,
  BRAKE_REFUSAL,
  BRAKE_REPORT,
  botSettingsErrors,
  botValues,
  brakeOf,
  brakes,
  brakeTold,
  stageLabel,
  stageOf,
} from './bot-brake.ts';

const DEFAULTS = {
  botLightPerMinute: 30,
  botLightGap: 1,
  botStrongPerMinute: 10,
  botStrongGap: 5,
  botBrakeMessage: 0,
  accountDetect: 0,
};

describe('the stages of the check (#468, decision 3)', () => {
  it('are the four of the owner, in order', () => {
    expect(BOT_STAGES.map((s) => s.label)).toEqual([
      'Aus',
      'Prüfen',
      'Prüfen + leichte Bremse',
      'Prüfen + starke Bremse',
    ]);
    expect(BOT_STAGES.map((s) => stageLabel(s.stage))).toEqual(
      BOT_STAGES.map((s) => s.label),
    );
  });

  it('reads only a stage, as a number', () => {
    for (const stage of [0, 1, 2, 3]) expect(stageOf(stage)).toBe(stage);
    for (const raw of ['1', 4, -1, 1.5, true, null, undefined])
      expect(stageOf(raw)).toBeNull();
  });

  it('brakes from the light brake on', () => {
    expect([0, 1, 2, 3].map((s) => brakes(s as 0 | 1 | 2 | 3))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });
});

describe('the settings of the tab „Automatisierung“ (#468)', () => {
  it('start at the proposed values, each with its explanation', () => {
    expect(botValues(() => undefined)).toEqual(DEFAULTS);
    for (const s of BOT_SETTINGS) {
      expect(s.explain.length, s.key).toBeGreaterThan(20);
      expect(s.fallback, s.key).toBeGreaterThanOrEqual(s.min);
      expect(s.fallback, s.key).toBeLessThanOrEqual(s.max);
    }
    expect(botValues((k) => (k === 'botLightGap' ? 3 : undefined))).toEqual({
      ...DEFAULTS,
      botLightGap: 3,
    });
  });

  it('refuse an empty field, a blank, no value and a text that is no whole number, per key (review of #501)', () => {
    const fine = Object.fromEntries(
      BOT_SETTINGS.map((s) => [s.key, String(s.fallback)]),
    );
    for (const s of BOT_SETTINGS)
      for (const bad of [
        '',
        ' ',
        null,
        undefined,
        'abc',
        '1e1',
        '0x1',
        '1.5',
        '+1',
        '--1',
        true,
      ])
        expect(
          botSettingsErrors({ ...fine, [s.key]: bad }),
          `${s.key} = ${JSON.stringify(bad)}`,
        ).toEqual([`${s.label}: ganze Zahl von ${s.min} bis ${s.max}.`]);
    // A whole number as a number or as digits, blanks around them allowed.
    for (const ok of [
      String(BOT_SETTINGS[0]!.fallback),
      ` ${BOT_SETTINGS[0]!.fallback} `,
      BOT_SETTINGS[0]!.fallback,
    ])
      expect(
        botSettingsErrors({ ...fine, [BOT_SETTINGS[0]!.key]: ok }),
      ).toEqual([]);
    expect(botSettingsErrors({ ...fine, botLightGap: '-1' })).toEqual([
      'Leichte Bremse: Mindestabstand (s): ganze Zahl von 0 bis 60.',
    ]);
  });

  it('refuse every value out of its range, in their order, and take the edges', () => {
    expect(botSettingsErrors(DEFAULTS)).toEqual([]);
    expect(
      botSettingsErrors({
        botLightPerMinute: '1',
        botLightGap: '60',
        botStrongPerMinute: 119,
        botStrongGap: 0,
        botBrakeMessage: '1',
        accountDetect: 1,
      }),
    ).toEqual([]);
    expect(
      botSettingsErrors({
        botLightPerMinute: 0,
        botLightGap: 61,
        botStrongPerMinute: 1.5,
        botStrongGap: 'x',
        botBrakeMessage: 2,
        accountDetect: -1,
      }),
    ).toEqual([
      'Leichte Bremse: Aktionen je Minute: ganze Zahl von 1 bis 119.',
      'Leichte Bremse: Mindestabstand (s): ganze Zahl von 0 bis 60.',
      'Starke Bremse: Aktionen je Minute: ganze Zahl von 1 bis 119.',
      'Starke Bremse: Mindestabstand (s): ganze Zahl von 0 bis 60.',
      'Nachricht bei Bremse: ganze Zahl von 0 bis 1.',
      'Erkennung von Kontoteilung und Mehrfachkonten: ganze Zahl von 0 bis 1.',
    ]);
    expect(botSettingsErrors({})).toHaveLength(BOT_SETTINGS.length);
  });

  it('give each braking stage its own brake, and none to the others', () => {
    const values = { ...DEFAULTS, botLightGap: 2 };
    expect(brakeOf(0, values)).toBeNull();
    expect(brakeOf(1, values)).toBeNull();
    expect(brakeOf(2, values)).toEqual({ perMinute: 30, gapMs: 2000 });
    expect(brakeOf(3, values)).toEqual({ perMinute: 10, gapMs: 5000 });
  });

  it('tell the player only with „Nachricht bei Bremse“ on', () => {
    expect(brakeTold(DEFAULTS)).toBe(false);
    expect(brakeTold({ ...DEFAULTS, botBrakeMessage: 1 })).toBe(true);
    expect(
      BOT_SETTINGS.find((s) => s.key === 'botBrakeMessage')!.choices,
    ).toEqual([
      { value: 1, label: 'An' },
      { value: 0, label: 'Aus' },
    ]);
  });

  it('words the refusal as the owner did and the report [V]', () => {
    expect(BRAKE_REFUSAL).toBe(
      'Dein Konto ist gebremst: Die Spielleitung prüft auffällig automatisierte Aktionen. Bitte warte kurz zwischen deinen Aktionen.',
    );
    expect(BRAKE_REPORT.title).toBe('Hinweis der Spielleitung');
    expect(BRAKE_REPORT.text.startsWith('Hinweis der Spielleitung: ')).toBe(
      true,
    );
  });
});
