// The names the forms are kept under over the reload of a new build (#560):
// the reload puts a form back by its name (form-state.svelte.ts), so a
// renamed form would come back empty after an update (#727).
import { afterEach, describe, expect, it } from 'vitest';
import { adminForm } from './admin-form.svelte.ts';
import { botForm } from './bot-form.svelte.ts';
import { fleetForm } from './fleet-form.svelte.ts';
import { forgetForms, snapshotForms } from './form-state.svelte.ts';
import { optionsForm } from './options-form.svelte.ts';

afterEach(forgetForms);

describe('the names the forms are kept under', () => {
  it('are admin, bot, fleet and options, each with what was typed', () => {
    adminForm.invite = 'anna@example.org';
    botForm.interval = '5';
    fleetForm.ships.kreuzer = '3';
    optionsForm.report = 'Fehler';
    const forms = snapshotForms();
    expect(forms.admin).toEqual({ invite: 'anna@example.org' });
    expect(forms.bot).toEqual({ interval: '5' });
    expect(forms.fleet).toMatchObject({ ships: { kreuzer: '3' } });
    expect(forms.options).toEqual({ report: 'Fehler' });
  });
});
