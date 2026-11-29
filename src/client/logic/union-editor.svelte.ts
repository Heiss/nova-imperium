import { formState } from './form-state.svelte.ts';

function initialSelection() {
  return { plan: '', contribution: '' };
}

export const unionEditor = formState(initialSelection);
