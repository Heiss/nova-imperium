// The tab „Automatisierung“ (#468): one field per setting with its value and
// its explanation, the switch as a choice, a typed value kept over a redraw.
import { render } from 'svelte/server';
import { afterEach, describe, expect, it } from 'vitest';
import { BOT_SETTINGS, botValues } from '../../core/bot-brake.ts';
import { stripComments } from '../../test/markup.ts';
import { botForm, forgetBotForm } from '../logic/bot-form.svelte.ts';
import AdminAutomation from './AdminAutomation.svelte';

const html = () =>
  stripComments(
    render(AdminAutomation, {
      props: {
        specs: BOT_SETTINGS,
        values: botValues((k) => (k === 'botStrongGap' ? 8 : undefined)),
      },
    }).body,
  );

afterEach(() => forgetBotForm());

describe('the tab „Automatisierung“ (#468)', () => {
  it('shows every setting with its saved value and what it does', () => {
    const page = html();
    for (const s of BOT_SETTINGS) {
      expect(page).toContain(`<label for="bot_${s.key}">${s.label}</label>`);
      expect(page).toContain(
        `<span class="dim" id="bot_${s.key}_explain">${s.explain}</span>`,
      );
      expect(page).toContain(`aria-describedby="bot_${s.key}_explain"`);
    }
    expect(page).toMatch(/id="bot_botStrongGap"[^>]*value="8"/);
    expect(page).toMatch(/id="bot_botLightPerMinute"[^>]*min="1" max="119"/);
    // The switch is a choice of „An“ and „Aus“, at „Aus“.
    expect(page).toContain('<option value="1">An</option>');
    expect(page).toMatch(/<option value="0" selected[^>]*>Aus<\/option>/);
    expect(page).toContain(
      '<button data-act="saveBotSettings">Automatisierung speichern</button>',
    );
  });

  it('keeps what the admin typed over a redraw', () => {
    botForm.botLightGap = '4';
    expect(html()).toMatch(/id="bot_botLightGap"[^>]*value="4"/);
  });
});
