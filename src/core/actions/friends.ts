// The input of the actions of the buddy list (#317); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  requestFriend: input<{ name: string }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  answerFriend: input<{ uid: Attr; accept: boolean }>({
    kind: 'change',
    journal: { uid: 'seat', accept: 'keep' },
  }),
  cancelFriend: input<{ uid: Attr }>({
    kind: 'change',
    journal: { uid: 'seat' },
  }),
  removeFriend: input<{ uid: Attr }>({
    kind: 'change',
    journal: { uid: 'seat' },
  }),
};
