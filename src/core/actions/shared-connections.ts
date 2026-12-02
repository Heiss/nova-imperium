// The input of the actions of the shared connections (#540); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  askSharedConnection: input<{ name: string }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  answerSharedConnection: input<{ userId: Attr; accept: boolean }>({
    kind: 'change',
    journal: { userId: 'seat', accept: 'keep' },
  }),
  endSharedConnection: input<{ userId: Attr }>({
    kind: 'change',
    journal: { userId: 'seat' },
  }),
  /** The admin's: confirms the pair of <one> and <other>. */
  confirmSharedConnection: input<{ first: Attr; other: Attr }>({
    kind: 'change',
    journal: { first: 'seat', other: 'seat' },
  }),
  /** The admin's: closes a case of the account watch. */
  closeAccountCase: input<{ id: Attr }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
};
