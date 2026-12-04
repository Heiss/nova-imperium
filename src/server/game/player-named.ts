// The player a client names (#581; owner, 2026-12-03): the friend request, the
// private messages, the attack union and the login take a name typed by the
// player. An empty name and a name over the limit belong to nobody, so they are
// answered like an unknown name, before the database is asked. A short name
// is asked: accounts from before #581 may have one (a single emoji).
import { clean } from '../../core/clean-text.ts';
import { playerNameError } from '../../core/player-name.ts';
import type { User } from '../db/repos/players.ts';
import type { Ctx } from './context.ts';

/** The player of the name, or null: an unknown name, an empty one and one over the limit alike. */
export function playerNamed(context: Ctx, name: unknown): User | null {
  const text = clean(name);
  return text === '' || playerNameError(text) === 'long'
    ? null
    : context.players.byName(text);
}
