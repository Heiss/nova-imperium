// The buttons of the shared connections (#540): „Melden“ in „Optionen“ with
// the typed name, „Bestätigen“ and „Ablehnen“ of a request, „Beenden“; the
// admin's „Bestätigen“ of a pair and „Erledigt“ of a case.
import { val } from '../dom.ts';
import type { ClientFeature } from './contract.ts';

export const clientFeature = {
  acts: ({ act }) => ({
    askSharedConnection: async () => {
      const name = val('#shared_name').trim();
      return name ? act('askSharedConnection', { name }) : false;
    },
    answerSharedConnection: (d) =>
      act('answerSharedConnection', { uid: d.uid, accept: d.accept === '1' }),
    endSharedConnection: (d) => act('endSharedConnection', { uid: d.uid }),
    confirmSharedConnection: (d) =>
      act('confirmSharedConnection', { one: d.one, other: d.other }),
    closeAccountCase: (d) => act('closeAccountCase', { id: d.id }),
  }),
} satisfies ClientFeature;
