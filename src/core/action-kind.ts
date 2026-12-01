// The class of every action for the count of „Spielaktionen“ of the own
// activity (#335, okf/features/own-activity.md, „The play actions from the
// journal“). Every action declares its class in its feature, next to its
// input (`input({ kind, … })`, action-input.ts, #582): a new action without
// a class is a type error.
import type { ActionKind } from './action-input.ts';
import { type ActionName, DECLARED_ACTIONS } from './actions.ts';

export type { ActionKind } from './action-input.ts';

/** The class of every action, as its feature declares it (#582). */
export const ACTION_KIND: Readonly<Record<ActionName, ActionKind>> =
  Object.fromEntries(
    Object.entries(DECLARED_ACTIONS).map(([name, { kind }]) => [name, kind]),
  ) as Record<ActionName, ActionKind>;

/**
 * True when `name` is a known action of a class that counts as a play action.
 * An unknown name, also one of the object prototype, reads no class.
 */
export function countsAsPlayAction(name: string): boolean {
  const kind: unknown = ACTION_KIND[name as ActionName];
  return kind === 'change' || kind === 'click';
}
