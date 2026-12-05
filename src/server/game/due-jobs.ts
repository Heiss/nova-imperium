// The handlers of the due jobs (#377): what the clock does with a job of each
// kind, collected from the `dueJobs` of every server feature. Read by the two
// callers of `tick`, the action dispatcher and the beat of the clock.
import { SERVER_FEATURES } from '../features.gen.ts';
import { assembleDueJobs } from './assemble.ts';

export const DUE_JOBS = assembleDueJobs(SERVER_FEATURES);
