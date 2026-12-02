// „Umbenennen“ of the shown planet or moon: the button opens a dialog with
// the name, its button sends it.
import { clean } from '../../core/clean-text.ts';
import { MAX_PLANET_NAME, planetNameError } from '../../core/planet-name.ts';
import { PLANET_NAME_ERROR } from '../../core/planet-name-texts.ts';
import { val } from '../dom.ts';
import { esc } from '../logic/format.ts';
import { client } from '../logic/state.svelte.ts';
import type { ClientFeature } from './contract.ts';

export const clientFeature = {
  acts: ({ act, modal, toast }) => ({
    rename: () =>
      modal(
        `<p><b>${client.view!.P.kind === 'moon' ? 'Mond' : 'Planet'} umbenennen</b></p><input id="rn" maxlength="${MAX_PLANET_NAME}" value="${esc(client.view!.P.name)}" aria-label="Neuer Name"> <button data-act="doRename">OK</button> <button data-act="closeModal">Abbrechen</button>`,
      ),
    doRename: () => {
      const n = clean(val('#rn'));
      modal('');
      // The check of the server (#214, #581), with its words.
      const error = planetNameError(n);
      if (error) return toast(PLANET_NAME_ERROR[error]);
      void act('rename', { name: n });
    },
  }),
} satisfies ClientFeature;
