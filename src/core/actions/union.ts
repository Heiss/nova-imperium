// The input of the actions of the attack unions (#317); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

import type { Coords, Levels } from '../types.ts';

export const actionInputs = {
  createUnionDraft: input<{
    to: Coords & { kind: 'planet' | 'moon' };
    ships: Levels;
  }>(),
  saveUnionContribution: input<{
    id: string;
    contribution?: string;
    from: string;
    ships: Levels;
  }>(),
  removeUnionContribution: input<{ id: string; contribution: string }>(),
  setUnionArrival: input<{ id: string; arrival: number }>(),
  startUnionDraft: input<{ id: string; arrival?: number }>(),
  cancelUnionDraft: input<{ id: string }>(),
  inviteUnion: input<{ id: Attr; name: string }>(),
  /** The leader aborts the planned start of his fleet (#478). */
  cancelPlan: input<{ id: Attr }>(),
};
