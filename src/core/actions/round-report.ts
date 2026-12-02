// The input of the actions of the archive of the rounds (#317); see ../actions.ts.
import { input, type None } from '../action-input.ts';

export const actionInputs = {
  roundArchive: input<None>({ kind: 'view', journal: {} }),
  roundHistory: input<None>({ kind: 'view', journal: {} }),
  roundReport: input<{ round: number }>({
    kind: 'click',
    journal: { round: 'keep' },
  }),
  roundRewind: input<{ round: number }>({
    kind: 'click',
    journal: { round: 'keep' },
  }),
  roundParticipant: input<{ round: number; seat: number }>({
    kind: 'click',
    journal: { round: 'keep', seat: 'keep' },
  }),
};
