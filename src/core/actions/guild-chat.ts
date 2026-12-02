// The input of the actions of the guild chat (#317); see ../actions.ts.
import { input } from '../action-input.ts';

export const actionInputs = {
  sendGuildChat: input<{ text: string }>({
    kind: 'change',
    journal: { text: 'length' },
  }),
  deleteGuildChat: input<{ id: number }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
  seeGuildChat: input<{ id: number }>({
    kind: 'auto',
    journal: { id: 'keep' },
  }),
};
