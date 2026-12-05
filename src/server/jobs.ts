// The background jobs and the start of the game (#614, owner, 2026-12-01),
// walked from the lists the modules declare (`serverFeature.jobs` and
// `.starts`, generated in features.gen.ts): server.ts names no entry and no
// part of the start. The clock beats every second and sweeps every hour; every
// entry is isolated with its own error handling, so one that throws does not
// stop the others.
import { noteServerError } from './error-log.ts';
import { SERVER_FEATURES } from './features.gen.ts';
import { assembleJobs, assembleStarts } from './game/assemble.ts';
import type { Ctx } from './game/context.ts';
import type { JobEnv, ServerJob, StartEnv } from './game/feature.ts';

// The failure of a push delivery, where server.ts re-exports it for the tests (#614).
export { pushFailure } from './web-push.ts';

type Log = (message: string, error?: unknown) => void;

/** The jobs of the beat, in order: the arrivals, the highscore pass, the daily reward. */
export const BEAT_JOBS = assembleJobs(SERVER_FEATURES, 'beat');

/** The jobs of the hourly sweep, in order. */
export const HOURLY_JOBS = assembleJobs(SERVER_FEATURES, 'hourly');

/** The parts of the start after the database is open, in order. */
export const STARTS = assembleStarts(SERVER_FEATURES);

/**
 * Logs a failed background job as before and records it in the error log
 * (issue #126); `action` names the job.
 */
export function jobFailure(
  context: Ctx,
  logger: Log,
  action: string,
  version: string | null = null,
): (message: string, error: unknown) => void {
  return (message, error) => {
    logger(message, error);
    noteServerError(
      context,
      { action, error, context: message, version },
      logger,
    );
  };
}

/** Runs the jobs one after the other, each with its own error handling. */
function walk(
  jobs: readonly ServerJob[],
  context: Ctx,
  logger: Log,
  version: string | null,
  sweepApp?: () => void,
): void {
  const environment: JobEnv = {
    context,
    report: (action) => jobFailure(context, logger, action, version),
    ...(sweepApp && { sweepApp }),
  };
  for (const entry of jobs)
    try {
      entry.perform(environment);
    } catch (error) {
      jobFailure(context, logger, entry.action, version)(entry.failure, error);
    }
}

/** One beat of the game clock: runs the jobs of the beat in order; records what fails. */
export function clockBeat(
  context: Ctx,
  logger: Log,
  version: string | null,
): void {
  context.admin.noticeOtherWriters();
  walk(BEAT_JOBS, context, logger, version);
}

/** The hourly cleanup: runs the jobs of the sweep in order, the sweep of the app's limits with them. */
export function hourlySweep(
  context: Ctx,
  sweepApp: () => void,
  logger: Log,
  version: string | null,
): void {
  walk(HOURLY_JOBS, context, logger, version, sweepApp);
}

/**
 * Starts the parts of the start in order and answers the function that
 * stops them, in the opposite order, one after the other.
 */
export function startParts(
  environment: Omit<StartEnv, 'beat'>,
): () => Promise<void> {
  const stops: (() => void | Promise<void>)[] = [];
  const full: StartEnv = {
    ...environment,
    beat: () =>
      clockBeat(environment.context, environment.logger, environment.version),
  };
  for (const part of STARTS) {
    const stop = part.start(full);
    if (stop) stops.unshift(stop);
  }
  return async () => {
    for (const stop of stops) await stop();
  };
}
