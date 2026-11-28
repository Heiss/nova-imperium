// The presets of the round settings (#441, owner, 2026-11-27): a click on a
// preset asks first, „Umstellen“ fills the fields and saves nothing,
// „Abbrechen“ changes nothing, and only the save below applies the values.
// The open question is kept here, so a redraw of the page keeps it.
import { PRESETS, type PresetId } from '../../core/round.ts';

/** Where a preset is offered: the dialog „Neue Runde“ or the tab „Universum“. */
export type PresetPlace = 'round' | 'universe';

/** The question that is open, or none. */
export const presetAsk = $state<{
  place: PresetPlace | null;
  id: PresetId | null;
}>({ place: null, id: null });

/** The id of a preset as the page gives it, or null for an unknown one. */
export const presetOf = (id: string | undefined): PresetId | null =>
  PRESETS.find((p) => p.id === id)?.id ?? null;

/** Asks before the preset `id` is put into the fields of `place`. */
export function askPreset(place: PresetPlace, id: PresetId): void {
  presetAsk.place = place;
  presetAsk.id = id;
}

/** Closes the question; with `place`, only a question open there. */
export function closePreset(place?: PresetPlace): void {
  if (place && presetAsk.place !== place) return;
  presetAsk.place = null;
  presetAsk.id = null;
}

/** The parts of the row of the presets that the focus moves between. */
interface PresetRoot {
  contains(node: Node | null): boolean;
  querySelector(selector: string): { focus(): void } | null;
}

/**
 * Moves the focus with the question (#441, review of #498): into the question
 * when it opens, and back to the button of its preset when it closes, as
 * „Umstellen“ and „Abbrechen“ leave the page with it. A focus the admin put
 * elsewhere, outside the row, stays where it is.
 */
export function movePresetFocus(
  root: PresetRoot,
  was: PresetId | null,
  now: PresetId | null,
  active: Element | null,
): void {
  if (now === was) return;
  if (active && active !== document.body && !root.contains(active)) return;
  root
    .querySelector(
      now ? '[role=alertdialog]' : `[data-act=askPreset][data-id="${was}"]`,
    )
    ?.focus();
}

/** The question of a preset, in the owner's words (#441, 237). */
export const presetQuestion = (name: string): string =>
  `Sollen die Einstellungen auf die Voreinstellung „${name}“ umgestellt werden? Achtung: Erst „Speichern“ unten übernimmt die Änderung.`;
