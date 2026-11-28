// Opening the dialog „Neue Runde“ closes only a question of a preset left in
// the dialog, not one under „Universum“ (#441, review of #498).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { roundDefaults } from '../../test/fixtures.ts';
import { askPreset, closePreset, presetAsk } from '../logic/presets.svelte.ts';
import { client } from '../logic/state.svelte.ts';
import { clientFeature } from './round.ts';

afterEach(() => {
  closePreset();
  client.game = null;
});

const open = () => {
  client.game = {
    round: { number: 1, ...roundDefaults() },
    admin: { fresh: false },
  } as never;
  const modal = vi.fn();
  clientFeature.acts({ act: vi.fn(), modal } as never).reset!();
  return modal;
};

describe('opening „Neue Runde“ (#441)', () => {
  it('keeps a question open under „Universum“', () => {
    askPreset('universe', 'standard');
    const modal = open();
    expect(modal).toHaveBeenCalledTimes(1);
    expect(presetAsk).toEqual({ place: 'universe', id: 'standard' });
  });

  it('closes a question left in the old dialog', () => {
    askPreset('round', 'standard');
    open();
    expect(presetAsk).toEqual({ place: null, id: null });
  });
});
