// The player a client names (#581; owner, 2026-12-03): the friend request, the
// private messages, the attack union and the login take a name typed by the
// player. A name over the limit of a player name belongs to nobody, so it is
// answered like an unknown name, before the database is asked.
import { clean } from '../../core/clean-text.ts';
import { playerNameError } from '../../core/player-name.ts';
import type { User } from '../db/repos/players.ts';
import type { Ctx } from './context.ts';

/** The player of the name, or null: an unknown name and one over the limit alike. */
export function playerNamed(context: Ctx, name: unknown): User | null {
  const text = clean(name);
  return playerNameError(text) === 'long' ? null : context.players.byName(text);
}
