// The hourly sweep of the limits of the HTTP app (the rate limiters, the action
// keys, the error log's limits and the watch; #614): the app builds the sweep
// itself (`createApp`), the clock calls it as the last job of the hourly sweep.
import type { ServerFeature } from '../game/feature.ts';

export const serverFeature = {
  jobs: [
    {
      every: 'hourly',
      order: 50,
      name: 'app limits',
      action: 'sweep',
      failure: 'Sweep failed',
      perform: ({ sweepApp }) => sweepApp?.(),
    },
  ],
} satisfies ServerFeature;
