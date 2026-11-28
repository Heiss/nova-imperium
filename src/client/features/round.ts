// The browser side of the dialog „Neue Runde“ (#283), out of main.ts
// (ratchet #242): it shows one field per setting of the registry
// `ROUND_SETTINGS` and sends what the admin chose. A feature with a value
// per round adds its registry entry and changes nothing here.
import {
  ROUND_SETTINGS,
  type RoundSetting,
  roundFieldId,
  roundConfirm,
  roundPreview,
  roundRequest,
  type RoundRules,
  roundShown,
} from '../../core/round.ts';
import { roundWrong } from '../logic/admin-groups.svelte.ts';
import { closePreset } from '../logic/presets.svelte.ts';
import { client } from '../logic/state.svelte.ts';
import { roundDialog } from '../views/admin.ts';
import { showWrong } from './admin-groups.ts';
import type { ClientFeature } from './contract.ts';

const field = (s: RoundSetting): HTMLInputElement | null =>
  document.querySelector<HTMLInputElement>(`#${roundFieldId(s)}`);

/**
 * A number field as a number; an empty one as no number, which the request
 * sends as null, so the server refuses it also where 0 is allowed (#228).
 */
const numberOf = (raw: string | undefined): number =>
  raw ? Number(raw) : Number.NaN;

/** The values of the open dialog: a checkbox yes or no, a field as a number. */
const dialogValues = (
  settings: readonly RoundSetting[] = ROUND_SETTINGS,
): Record<string, number | boolean> =>
  Object.fromEntries(
    settings.map((s) => [
      s.name,
      s.kind === 'switch' ? !!field(s)?.checked : numberOf(field(s)?.value),
    ]),
  );

/** Writes a line of the dialog again; a dialog without it keeps nothing. */
const write = (selector: string, text: string): void => {
  const line = document.querySelector<HTMLElement>(selector);
  if (line) line.textContent = text;
};

/**
 * Brings the open dialog in line with its fields (#237): an entry that is
 * shown only while another field has a value is hidden or shown, and the
 * preview line of a group is written again. A hidden field keeps its value.
 */
export function syncRoundDialog(
  settings: readonly RoundSetting[] = ROUND_SETTINGS,
): void {
  const values = dialogValues(settings);
  for (const s of settings) {
    const wrap = document.querySelector<HTMLElement>(
      `[data-round-field="${roundFieldId(s)}"]`,
    );
    if (wrap) wrap.hidden = !roundShown(s, values);
    const group = s.group;
    if (group) {
      write(
        `#round-preview-${group.name}`,
        roundPreview(group, values, settings),
      );
      write(
        `#round-confirm-${group.name}`,
        roundConfirm(group, values, settings),
      );
    }
  }
}

/** The data-act handlers of „Neue Runde“. */
export const clientFeature = {
  listen: () => {
    const changed = (e: Event): void => {
      if ((e.target as HTMLElement | null)?.id?.startsWith('round-'))
        syncRoundDialog();
    };
    document.addEventListener('change', changed);
    document.addEventListener('input', changed);
  },
  acts: ({ act, modal }) => ({
    reset: () => {
      // A question of a preset left open goes with the old dialog (#441);
      // one open under „Universum“ stays (review of #498).
      closePreset('round');
      modal(
        roundDialog(
          client.game!.round,
          ROUND_SETTINGS,
          client.game!.admin?.fresh,
        ),
      );
    },
    doReset: () => {
      // Read before the dialog closes with its fields.
      const data = roundRequest(dialogValues());
      const wrong = roundWrong(
        { ...client.game!.round, ...client.game!.admin?.fresh } as RoundRules,
        data,
      );
      // A value the server will refuse (#357): the dialog stays open, its
      // group unfolds and its field takes the focus; the server still words
      // the refusal. Else the dialog closes as before.
      showWrong('round', wrong);
      if (!wrong.length) modal('');
      return act('reset', data);
    },
  }),
} satisfies ClientFeature;
