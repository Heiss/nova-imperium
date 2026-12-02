// What the player typed into a field of a view and has not sent yet (#118,
// package 8). The field shows the draft from here and writes every key back,
// so a redraw of the page (the poll of the state mounts the view anew) shows
// the same text again. A fresh render (another view or planet, a login) drops
// the drafts, as it dropped the typed fields before.
import { SvelteMap } from 'svelte/reactivity';
import { keptOnce } from './reload-keep.ts';

/**
 * The fields with a draft: the message of the guild chat (#169), the one of
 * the chat window (#496) and the name of a new buddy (#227).
 */
export type DraftField = 'guildChat' | 'windowChat' | 'friendName';

/** The chat window stays over a change of the view, and so does its draft (#496). */
const LASTING: ReadonlySet<DraftField> = new Set(['windowChat']);

const FIELDS: readonly DraftField[] = ['guildChat', 'windowChat', 'friendName'];

const isField = (field: string): field is DraftField =>
  FIELDS.some((f) => f === field);

class Drafts {
  readonly #text = new SvelteMap<DraftField, string>(
    Object.entries(keptOnce()?.drafts ?? {}).filter(
      (e): e is [DraftField, string] => isField(e[0]),
    ),
  );

  /** Every draft, for the reload of a new build (#560). */
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.#text);
  }

  /** The draft of the field, or the empty string. */
  get(field: DraftField): string {
    return this.#text.get(field) ?? '';
  }

  /** The player typed `text`; an empty text reads like no draft. */
  set(field: DraftField, text: string): void {
    this.#text.set(field, text);
  }

  /** Drops the draft of one field, e.g. once its message went through. */
  clear(field: DraftField): void {
    this.#text.delete(field);
  }

  /**
   * Drops the drafts of the views, or with `all` (a logout) every draft; the
   * one of the chat window stays over a change of the view (#496).
   */
  reset(all = false): void {
    for (const field of [...this.#text.keys()])
      if (all || !LASTING.has(field)) this.#text.delete(field);
  }
}

export const drafts = new Drafts();
