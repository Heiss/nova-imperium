// The input of the actions of the shared connections (#540); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  askSharedConnection: input<{ name: string }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  answerSharedConnection: input<{ uid: Attr; accept: boolean }>({
    kind: 'change',
    journal: { uid: 'seat', accept: 'keep' },
  }),
  endSharedConnection: input<{ uid: Attr }>({
    kind: 'change',
    journal: { uid: 'seat' },
  }),
  /** The admin's: confirms the pair of <one> and <other>. */
  confirmSharedConnection: input<{ one: Attr; other: Attr }>({
    kind: 'change',
    journal: { one: 'seat', other: 'seat' },
  }),
  /** The admin's: closes a case of the account watch. */
  closeAccountCase: input<{ id: Attr }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
};
