// The question of a preset closes only in its place, and the focus follows
// it (#441, review of #498).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askPreset,
  closePreset,
  movePresetFocus,
  presetAsk,
} from './presets.svelte.ts';

const body = { tag: 'body' } as unknown as Element;
const inside = { tag: 'inside' } as unknown as Element;
const outside = { tag: 'outside' } as unknown as Element;

let asked: string[];
let focused: string[];
const root = {
  contains: (node: Node | null) => node === (inside as unknown as Node),
  querySelector: (selector: string) => {
    asked.push(selector);
    return { focus: () => focused.push(selector) };
  },
};

beforeEach(() => {
  asked = [];
  focused = [];
  vi.stubGlobal('document', { body });
});
afterEach(() => {
  vi.unstubAllGlobals();
  closePreset();
});

describe('closing the question of a preset (#441)', () => {
  it('closes any question without a place', () => {
    askPreset('universe', 'standard');
    closePreset();
    expect(presetAsk).toEqual({ place: null, id: null });
  });

  it('with a place, closes only the question open there', () => {
    askPreset('universe', 'standard');
    closePreset('round');
    expect(presetAsk).toEqual({ place: 'universe', id: 'standard' });
    closePreset('universe');
    expect(presetAsk).toEqual({ place: null, id: null });
  });
});

describe('the focus of the question of a preset (#441, review of #498)', () => {
  const QUESTION = '[role=alertdialog]';
  const BUTTON = '[data-act=askPreset][data-id="standard"]';

  it('moves into the question when it opens', () => {
    movePresetFocus(root, null, 'standard', inside);
    expect(focused).toEqual([QUESTION]);
  });

  it('goes back to the button of the preset when it closes', () => {
    movePresetFocus(root, 'standard', null, body);
    movePresetFocus(root, 'standard', null, null);
    movePresetFocus(root, 'standard', null, inside);
    expect(focused).toEqual([BUTTON, BUTTON, BUTTON]);
  });

  it('stays where the admin put it outside the row', () => {
    movePresetFocus(root, null, 'standard', outside);
    movePresetFocus(root, 'standard', null, outside);
    expect(asked).toEqual([]);
  });

  it('does nothing while the question stays as it is', () => {
    movePresetFocus(root, null, null, body);
    movePresetFocus(root, 'standard', 'standard', body);
    expect(asked).toEqual([]);
  });

  it('skips a part that is not there', () => {
    const empty = { contains: () => false, querySelector: () => null };
    expect(() => movePresetFocus(empty, null, 'standard', body)).not.toThrow();
  });
});
