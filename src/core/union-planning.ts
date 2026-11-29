import type { Coords, Levels } from './types.ts';

export const UNION_PLAN_TTL = 24 * 60 * 60 * 1000;
export const UNION_PLAN_SPEED = 10;

export const earliestUnionArrival = (now: number, duration: number): number =>
  Math.ceil((now + duration) / 60_000) * 60_000;

export interface UnionContribution {
  id: string;
  owner: string;
  from: string;
  origin: Coords;
  ships: Levels;
  fuel: number;
  /** Set only after the leader starts the union. */
  dep?: number;
}

export interface UnionDraft {
  id: string;
  leader: string;
  to: string;
  targetOwner: string;
  destination: Coords;
  expires: number;
  invited: string[];
  contributions: UnionContribution[];
  desired?: number;
  arrival?: number;
}

interface UnionPlanningSource extends Coords {
  id: string;
  name: string;
  kind: 'planet' | 'moon';
  ships: Levels;
}

export interface UnionPlanningView {
  plans: Array<
    Omit<UnionDraft, 'targetOwner' | 'contributions'> & {
      longest?: number;
      suggestions: string[];
      contributions: Array<
        Pick<UnionContribution, 'id' | 'owner' | 'from' | 'origin' | 'dep'> &
          Partial<Pick<UnionContribution, 'ships' | 'fuel'>>
      >;
    }
  >;
  sources: UnionPlanningSource[];
}
