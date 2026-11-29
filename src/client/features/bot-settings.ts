// „Automatisierung speichern“ in the tab „Automatisierung“ (#468): the values
// of the two brakes and the switch „Nachricht bei Bremse“ as the fields show
// them. A refusal keeps what was typed; a saved form shows the server again.
import { val } from '../dom.ts';
import { forgetBotForm } from '../logic/bot-form.svelte.ts';
import { client } from '../logic/state.svelte.ts';
import type { ClientFeature } from './contract.ts';

export const clientFeature = {
  acts: ({ act }) => ({
    saveBotSettings: async () => {
      const specs = client.game?.botSettings?.specs ?? [];
      const settings = Object.fromEntries(
        specs.map((s) => [s.key, val(`#bot_${s.key}`)]),
      );
      const saved = await act('botSettings', { settings });
      if (saved) forgetBotForm();
      return saved;
    },
  }),
} satisfies ClientFeature;
