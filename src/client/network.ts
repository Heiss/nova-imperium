// The network of the client (#560): the only module that calls `fetch`
// (eslint.config.js). Every call carries the build id; the 409 of an older
// build loads the page once (logic/transport.ts). api.ts adds the rules of
// the game's calls on top; the calls on the side are here.
import { BUILD } from './build.ts';
import { createQuiet, createRaw } from './logic/transport.ts';

/** The page of a build already loaded again once: no second time [V]. */
const RELOADED = 'nova-build-reloaded';

/**
 * The server serves another build: loads the page once per build. Should
 * the new page still be refused, or the browser keep no storage, the call's
 * error stays on the page instead of a loop.
 */
function reloadOnce(): void {
  try {
    if (sessionStorage.getItem(RELOADED) === BUILD) return;
    sessionStorage.setItem(RELOADED, BUILD);
  } catch {
    return;
  }
  location.reload();
}

// The build on the page, for the calls the E2E suite sends by hand
// (e2e/helpers.ts `buildOf`); it is in app.js anyway.
if (typeof document !== 'undefined')
  document.documentElement.dataset.build = BUILD;

export const network = {
  fetch: (...args: Parameters<typeof fetch>) => fetch(...args),
  build: BUILD,
  reload: reloadOnce,
};

/** A call on the side that shows and reports nothing (logic/transport.ts). */
export const quiet = createQuiet(network);

/** The same, outliving the page (the play time when the page goes). */
export const lasting = createQuiet(network, true);

/** The answer itself: a download, the health check. */
export const raw = createRaw(network);
