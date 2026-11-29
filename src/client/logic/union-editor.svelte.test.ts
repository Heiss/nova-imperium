import { expect, it } from 'vitest';
import { forgetForms } from './form-state.svelte.ts';
import { unionEditor } from './union-editor.svelte.ts';

it('clears the open plan and selected contribution when the form is reset', () => {
  expect(unionEditor).toEqual({ plan: '', contribution: '' });
  unionEditor.plan = 'plan-1';
  unionEditor.contribution = 'fleet-1';
  forgetForms();
  expect(unionEditor).toEqual({ plan: '', contribution: '' });
});
