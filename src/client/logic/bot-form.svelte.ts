// What the admin typed in the tab „Automatisierung“ (#468) and has not saved,
// by key: kept over the redraw of the poll, dropped by a fresh render, a
// logout and a save (form-state.svelte.ts).
import { formState } from './form-state.svelte.ts';

export const botForm = formState('bot', (): Record<string, string> => ({}));

/** Forgets what was typed, so the fields show the saved values again. */
export function forgetBotForm(): void {
  for (const key of Object.keys(botForm)) delete botForm[key];
}
