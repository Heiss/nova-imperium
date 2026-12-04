// A lazy script that does not load (#482 D1; owner, 2026-12-03, Q39): a
// deploy renames every file of the build, so a tab of the old build gets a
// 404 for the script of a view it opens late. The failure is handled like the
// 409 of the build check: the page asks the server once, with the build id, as
// every call does. A 409 means this page is of an older build: the call
// (`api`) has loaded the page again or shown „Eine neue Version ist da.“
// (network.ts), so nothing is reported. Any other answer means another cause,
// a file of this very build that is missing or a network that failed: that
// failure is reported to the error log as before, so it stays visible. The
// failed import is never kept: the caller gets null and may load again.
import { api } from './api.ts';
import { reportError } from './error-log.ts';
import { describeError } from './logic/error-report.ts';
import { ApiError } from './logic/transport.ts';
import { maintenanceText } from './maintenance.ts';

/** A cheap public call that every build answers; the build check runs before any route. */
const CHECK = '/api/account/policy';

/** Whether the server serves another build than this page: its answer to the check is the 409. */
async function isStale(): Promise<boolean> {
  try {
    await api(CHECK);
    return false;
  } catch (error) {
    return error instanceof ApiError && error.status === 409;
  }
}

/**
 * Loads a lazy script. The module, or null when it did not load: then the
 * page was told of its old build (and nothing is reported), or the failure
 * went to the error log, except while the server is in maintenance (its
 * banner says why), and `failed` runs, for a view that says so.
 */
export async function loadLazy<Module>(
  load: () => Promise<Module>,
  failed?: () => void,
): Promise<Module | null> {
  try {
    return await load();
  } catch (failure) {
    if (await isStale()) return null;
    if (maintenanceText() === null)
      reportError({ kind: 'rejection', ...describeError(failure) });
    // Another cause: the view may say so (a stale build is told by the page itself).
    failed?.();
    return null;
  }
}
