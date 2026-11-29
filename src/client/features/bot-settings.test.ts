// „Automatisierung speichern“ (#468): sends the fields by key and forgets what
// was typed once the server saved it; a refusal keeps it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOT_SETTINGS } from '../../core/bot-brake.ts';
import { botForm, forgetBotForm } from '../logic/bot-form.svelte.ts';
import { client } from '../logic/state.svelte.ts';
import { clientFeature } from './bot-settings.ts';

let fields: Record<string, { value: string }>;

beforeEach(() => {
  fields = Object.fromEntries(
    BOT_SETTINGS.map((s, i) => [`#bot_${s.key}`, { value: String(i) }]),
  );
  vi.stubGlobal('document', {
    querySelector: (sel: string) => fields[sel] ?? null,
  });
  client.game = {
    botSettings: { specs: BOT_SETTINGS, values: {} },
  } as never;
});
afterEach(() => {
  vi.unstubAllGlobals();
  client.game = null;
  forgetBotForm();
});

describe('„Automatisierung speichern“ (#468)', () => {
  it('sends every field by key and forgets the typed values when saved', async () => {
    botForm.botLightGap = '7';
    const act = vi.fn(async () => true);
    const saved = await clientFeature.acts({ act } as never).saveBotSettings!();
    expect(saved).toBe(true);
    expect(act).toHaveBeenCalledWith('botSettings', {
      settings: Object.fromEntries(
        BOT_SETTINGS.map((s, i) => [s.key, String(i)]),
      ),
    });
    expect(botForm).toEqual({});
  });

  it('keeps the typed values when the server refuses', async () => {
    botForm.botLightGap = '700';
    const act = vi.fn(async () => false);
    await clientFeature.acts({ act } as never).saveBotSettings!();
    expect(botForm).toEqual({ botLightGap: '700' });
  });

  it('sends nothing but an empty object without the settings or without a state', async () => {
    for (const game of [{}, null]) {
      client.game = game as never;
      const act = vi.fn(async () => true);
      await clientFeature.acts({ act } as never).saveBotSettings!();
      expect(act).toHaveBeenCalledWith('botSettings', { settings: {} });
    }
  });
});
