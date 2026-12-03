// The page without a connection (#482 D4; owner, 2026-12-03): the worker
// (static/push-worker.js) keeps the shell of the build, so a page loaded
// without a connection starts; its state cannot be asked for, and the page
// says so instead of showing the login. It asks the health check every 15
// seconds, and when the browser says it is online again, and starts again
// when the server answers.
import { $ } from './dom.ts';
import { raw } from './network.ts';
import { OFFLINE_TEXT } from './offline.de.ts';

const POLL_MS = 15000;
let shown = false;
let listening = false;
let asking = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let again: () => void = () => undefined;

/** What to do when the server answers again: start the page again. */
export function whenReconnected(action: () => void): void {
  again = action;
}

/** Whether the notice is on the page. */
export const isOffline = (): boolean => shown;

/**
 * Whether an error is the missing answer of the server: the browser's fetch
 * rejects with a TypeError when there is no connection. The refusals of the
 * server are `ApiError`s, a session that is gone an `AuthError`.
 */
export const hasNoAnswer = (error: unknown): boolean =>
  error instanceof TypeError;

/** The next question to the health check, in 15 seconds; one at a time. */
function askLater(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void checkBack(), POLL_MS);
}

/** The notice over the page; it stays until the server answers. */
export function showOffline(): void {
  let notice = $('#offline');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'offline';
    notice.className = 'maintenance';
    notice.setAttribute('role', 'status');
    document.body.prepend(notice);
  }
  notice.textContent = OFFLINE_TEXT;
  if (!listening) window.addEventListener('online', () => void checkBack());
  listening = true;
  if (!shown) askLater();
  shown = true;
}

/** Asks the health check: any answer of the server ends the notice and starts the page again. */
async function checkBack(): Promise<void> {
  if (!shown || asking) return;
  asking = true;
  try {
    const answer = await raw('/healthz', { cache: 'no-store' });
    // The server answers, or tells of its maintenance (its banner takes over
    // with the next call); an error of a proxy before a server that is down
    // is no answer.
    if (answer.status >= 500 && !answer.headers.has('nova-maintenance'))
      return askLater();
    shown = false;
    $('#offline')?.remove();
    again();
  } catch {
    askLater();
  } finally {
    asking = false;
  }
}

/**
 * The worker keeps the shell for the next start without a connection; it is
 * registered once the page has loaded, so it competes with nothing. A browser
 * that has no worker (an address without https) plays on as before.
 */
export function keepShell(): void {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/push-worker.js').catch(() => undefined);
  });
}
