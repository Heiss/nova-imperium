import { describe, expect, it } from 'vitest';
import { text } from '../../core/text.ts';
import {
  explainMode,
  explainChoices,
  explanation,
  PANEL_ID,
  paragraphs,
  takesFocus,
} from './explain.ts';

const metal = text('metal')!;

describe('the „?“ of an entry per display mode (#63, #285 B2)', () => {
  it('„Anzeigen“: a „?“ that opens the article in the side panel', () => {
    expect(explanation('metal', metal, 'icon', {})).toEqual({
      key: 'metal',
      button: 'exq_metal',
      panel: PANEL_ID,
      name: 'Adamant-Tiefbohrung',
      open: false,
    });
    expect(PANEL_ID).toBe('lexicanum-panel');
    expect(explanation('metal', metal, 'icon', { metal: true })!.open).toBe(
      true,
    );
    expect(explanation('metal', metal, 'icon', { crystal: true })!.open).toBe(
      false,
    );
  });

  it('„Ausblenden“: no „?“', () => {
    expect(explanation('metal', metal, 'hidden', { metal: true })).toBeNull();
  });

  it('turns a stored „Immer anzeigen“ and a missing or unknown mode into the „?“', () => {
    expect(explainMode(undefined)).toBe('icon');
    expect(explainMode('never')).toBe('icon');
    expect(explainMode('always')).toBe('icon');
    expect(explainMode('hidden')).toBe('hidden');
    expect(explanation('metal', metal, 'always', {})).not.toBeNull();
    expect(explanation('metal', metal, undefined, {})).not.toBeNull();
  });

  it('splits a text into its paragraphs at blank lines only', () => {
    expect(paragraphs('Eins.\n\nZwei.')).toEqual(['Eins.', 'Zwei.']);
    expect(paragraphs('Eins.\nnoch eins.')).toEqual(['Eins.\nnoch eins.']);
    expect(paragraphs(' Eins. \n\n Zwei. ')).toEqual(['Eins.', 'Zwei.']);
    expect(paragraphs(text('lab')!.lt!)).toHaveLength(2);
  });
});

describe('the option in „Optionen“ (#285 B2)', () => {
  it('offers the two values and selects the current one', () => {
    expect(explainChoices('hidden')).toEqual([
      { value: 'icon', label: 'Anzeigen', selected: false },
      { value: 'hidden', label: 'Ausblenden', selected: true },
    ]);
  });

  it('selects „Anzeigen“ for a player without a stored mode or with „Immer anzeigen“', () => {
    for (const mode of [undefined, 'always'])
      expect(explainChoices(mode).filter((c) => c.selected)).toEqual([
        { value: 'icon', label: 'Anzeigen', selected: true },
      ]);
  });
});

describe('the focus of the side panel (#514)', () => {
  it('goes to the panel only when a different article opens, not on a render of the same', () => {
    expect(takesFocus(null, 'metal')).toBe(true);
    expect(takesFocus('metal', 'metal')).toBe(false);
    expect(takesFocus('metal', 'crystal')).toBe(true);
    // Closed: nothing to focus; opened again, it takes the focus again.
    expect(takesFocus('metal', null)).toBe(false);
    expect(takesFocus(null, null)).toBe(false);
  });
});
