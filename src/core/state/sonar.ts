// The key of the standing Auspex-Sondenschiffe in the state (#782, #747, #317).
import type { Coords } from '../types.ts';

/** A ship that stands at a free position, as the Sternenkarte shows it. */
type StandingShip = Coords & {
  id: string;
  /** Its owner, by player id. */
  owner: string;
};

export type StateShape = {
  /**
   * The Auspex-Sondenschiffe that stand (owner, 2026-12-04): the own ones and,
   * for a player with the research Auspex-Kartographie, all; else none.
   */
  sonarShips: StandingShip[];
};
