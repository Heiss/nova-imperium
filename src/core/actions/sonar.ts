// The input of the action of the Auspex-Sondenschiff (#747); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  sonarScan: input<{ fleet: Attr }>({
    kind: 'click',
    journal: { fleet: 'keep' },
  }),
};
