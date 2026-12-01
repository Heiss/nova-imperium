// The input of the actions of the shared connections (#540); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  askSharedConnection: input<{ name: string }>(),
  answerSharedConnection: input<{ uid: Attr; accept: boolean }>(),
  endSharedConnection: input<{ uid: Attr }>(),
  /** The admin's: confirms the pair of <one> and <other>. */
  confirmSharedConnection: input<{ one: Attr; other: Attr }>(),
  /** The admin's: closes a case of the account watch. */
  closeAccountCase: input<{ id: Attr }>(),
};
