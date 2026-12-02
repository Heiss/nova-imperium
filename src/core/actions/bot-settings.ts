// The input of „Automatisierung speichern“ (#468); see ../actions.ts.
import { input } from '../action-input.ts';

export const actionInputs = {
  /** The form sends the texts of its fields by key; the server reads numbers too. */
  botSettings: input<{
    settings: Readonly<Record<string, string | number>>;
  }>({ kind: 'change', journal: { settings: 'keep' } }),
};
