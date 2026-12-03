// The network of the client (#560): the only module that calls `fetch`
// (eslint.config.js). Every call carries the build id; the 409 of an older
// build loads the page once, keeping what was typed (logic/transport.ts,
// logic/reload-keep.ts). api.ts adds the rules of
// the game's calls on top; the calls on the side are here.
import { BUILD } from './build.ts';
import { drafts } from './logic/drafts.svelte.ts';
import { snapshotForms } from './logic/form-state.svelte.ts';
import { keep, tabStore } from './logic/reload-keep.ts';
import { createQuiet, createRaw } from './logic/transport.ts';

/** The page of a build already loaded again once: no second time [V]. */
const RELOADED = 'nova-build-reloaded';

/** The note when the new page is refused too (owner, 2026-12-01). */
const NEW_VERSION = 'Eine neue Version ist da.';
const RELOAD_NOW = 'Jetzt neu laden';

/** Loads the page again, with the forms and drafts the player typed (logic/reload-keep.ts). */
export function reloadKeeping(): void {
  keep(tabStore(), { forms: snapshotForms(), drafts: drafts.snapshot() });
  location.reload();
}

/** The note over the game with its button: the player loads the page. */
function showNewVersion(): void {
  if (document.getElementById('new-version')) return;
  const note = document.createElement('div');
  note.id = 'new-version';
  note.className = 'maintenance';
  note.setAttribute('role', 'status');
  note.textContent = `${NEW_VERSION} `;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = RELOAD_NOW;
  button.addEventListener('click', reloadKeeping);
  note.append(button);
  document.body.prepend(note);
}

/**
 * The server serves another build: loads the page once per build, keeping
 * what was typed; the refused action is not sent again. Should the new page
 * still be refused, or the browser keep no storage, the note with its
 * button stays instead of a loop (owner, 2026-12-01).
 */
function reloadOnce(): void {
  try {
    if (sessionStorage.getItem(RELOADED) === BUILD) return showNewVersion();
    sessionStorage.setItem(RELOADED, BUILD);
  } catch {
    return showNewVersion();
  }
  reloadKeeping();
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
