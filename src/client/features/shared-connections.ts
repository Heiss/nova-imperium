// The buttons of the shared connections (#540): „Melden“ in „Optionen“ with
// the typed name, „Bestätigen“ and „Ablehnen“ of a request, „Beenden“; the
// admin's „Bestätigen“ of a pair and „Erledigt“ of a case.
import { val } from '../dom.ts';
import type { ClientFeature } from './contract.ts';

export const clientFeature = {
  acts: ({ act: action }) => ({
    askSharedConnection: async () => {
      const name = val('#shared_name').trim();
      return name ? action('askSharedConnection', { name }) : false;
    },
    answerSharedConnection: (data) =>
      action('answerSharedConnection', {
        userId: data.userId,
        accept: data.accept === '1',
      }),
    endSharedConnection: (data) =>
      action('endSharedConnection', { userId: data.userId }),
    confirmSharedConnection: (data) =>
      action('confirmSharedConnection', {
        first: data.first,
        other: data.other,
      }),
    closeAccountCase: (data) => action('closeAccountCase', { id: data.id }),
  }),
} satisfies ClientFeature;
