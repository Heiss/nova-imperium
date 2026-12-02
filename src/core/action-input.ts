// The declaration of an action: each file of src/core/actions/ exports
// `actionInputs = { name: input<{ ... }>({ kind, journal }), ... }`; `ActionMap`
// (actions.ts) is the merge of them. Every action declares its input, its
// class for the play actions and what the journal keeps of its input, in its
// feature (#582); the tables `ACTION_KIND` (action-kind.ts) and `INPUT`
// (server/game/journal-input.ts) are made from them. Kept apart from
// actions.ts, which imports the generated list of those files.

/** What the browser reads from a `data-*` attribute: a text, or nothing when the attribute is missing. */
export type Attr = string | undefined;

/** The input of an action that takes none. */
export type None = Record<never, never>;

/**
 * The class of an action for the count of „Spielaktionen“ of the own activity
 * (#335, okf/features/own-activity.md):
 * - `change`: the action changes something; counted.
 * - `click`: a read the player starts on purpose by a click; counted.
 * - `view`: a read a view makes by itself; not counted.
 * - `auto`: a write the page sends by itself (the player does not start it on
 *   purpose); not counted.
 */
export type ActionKind = 'change' | 'click' | 'view' | 'auto';

/**
 * What the journal of the round keeps of a field of the input (#235,
 * server/game/journal-input.ts); a field without one is never stored:
 * - `keep`: an id, a key, a number, a switch or a place: stored as sent;
 * - `length`: a free text: only the number of its characters;
 * - `seat`: an account id: the seat of that account in the round;
 * - `seatByName`: an account name: the seat of the account of that name.
 */
export type JournalField = 'keep' | 'length' | 'seat' | 'seatByName';

/**
 * The journal rule of an action: its fields (and the planet the browser adds,
 * `planet`), or `scalars`, every field that is a number or a switch.
 */
export type JournalRule<T> =
  | Readonly<Partial<Record<(keyof T & string) | 'planet', JournalField>>>
  | 'scalars';

/** What an action declares besides its input (#582). */
export interface ActionRules<T> {
  readonly kind: ActionKind;
  readonly journal: JournalRule<T>;
}

/** Declares one action: the type of its input (the value holds none), its class and its journal rule. */
export const input = <T = None>(
  rules: ActionRules<T>,
): ActionRules<T> & { readonly input: T } =>
  rules as ActionRules<T> & { readonly input: T };
