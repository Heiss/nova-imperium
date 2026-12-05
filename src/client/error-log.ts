// The error log of the client (issue #126; formerly in main.ts): script
// errors, unhandled rejections and failed calls go to the server. Sent as a
// quiet call (network.ts), never through api(), so a failing report cannot
// loop.
import {
  type ClientError,
  createReporter,
  describeError,
} from './logic/error-report.ts';
import { endpoints } from './logic/sdk.ts';
import { client } from './logic/state.svelte.ts';
import { quiet } from './network.ts';
import { sdk } from './sdk.gen.ts';
import type { ClientPart } from './part.ts';

const server = sdk(endpoints(quiet));

export const reportError: (error: ClientError) => void = createReporter({
  send: (body) => server.errors.record(body),
  context: () => ({
    signedIn: client.game !== null,
    page: client.ui.view,
    version: client.ui.news?.version ?? '',
    browser: navigator.userAgent,
  }),
  now: Date.now,
});

/** Reports the errors of the page itself. */
export function watchErrors(): void {
  window.addEventListener('error', (event) =>
    reportError({
      kind: 'error',
      ...describeError(event.error ?? event.message),
    }),
  );
  window.addEventListener('unhandledrejection', (event) =>
    reportError({ kind: 'rejection', ...describeError(event.reason) }),
  );
}

/** The errors of the page are noted from the start on (#614). */
export const clientPart: ClientPart = {
  order: 20,
  name: 'errors',
  start: watchErrors,
};
