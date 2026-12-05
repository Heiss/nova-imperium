// The hourly purge of the sessions that ran out (#614): the first job of the
// hourly sweep; the sessions themselves are in auth.ts and the players
// repository.
import type { ServerFeature } from './game/feature.ts';

export const serverFeature = {
  jobs: [
    {
      every: 'hourly',
      order: 10,
      name: 'sessions',
      action: 'sweep',
      failure: 'Sweep failed',
      perform: ({ context }) =>
        void context.players.purgeSessions(context.now()),
    },
  ],
} satisfies ServerFeature;
