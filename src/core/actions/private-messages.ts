// The input of the actions of the private messages (#226, #317); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  sendPrivateMessage: input<{ name: string; text: string }>({
    kind: 'change',
    journal: { name: 'seatByName', text: 'length' },
  }),
  readPrivateMessages: input<{ name: Attr }>({
    kind: 'auto',
    journal: { name: 'seatByName' },
  }),
  deletePrivateMessage: input<{ id: number }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
  deletePrivateConversation: input<{ name: Attr }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  reportPrivateMessage: input<{ id: number }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
  blockPlayer: input<{ name: string }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  unblockPlayer: input<{ name: Attr }>({
    kind: 'change',
    journal: { name: 'seatByName' },
  }),
  privateMessageOptions: input<{ friendsOnly: boolean }>({
    kind: 'change',
    journal: { friendsOnly: 'keep' },
  }),
  /** The page of messages before the message `before` of the same conversation (Q27). */
  olderPrivateMessages: input<{ before: number }>({
    kind: 'click',
    journal: { before: 'keep' },
  }),
  /** The newest page of the conversation with the player `name`, when the player opens it (Q32). */
  openPrivateConversation: input<{ name: Attr }>({
    kind: 'click',
    journal: { name: 'seatByName' },
  }),
  /** The newest page of the sent messages, or the page before the sent message `before` (Q33). */
  sentPrivateMessages: input<{ before?: number }>({
    kind: 'click',
    journal: { before: 'keep' },
  }),
};
