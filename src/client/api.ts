// The call to the server of the whole client: the transport rules
// (logic/transport.ts) wired to the page, the banner, the error log and the
// session, over the network of network.ts.
import { reportError } from './error-log.ts';
import { createApi } from './logic/transport.ts';
import { client } from './logic/state.svelte.ts';
import { showMaintenance } from './maintenance.ts';
import { network } from './network.ts';
import { hideResending, showResending, showSending } from './resend-notice.ts';
import { signedOut } from './session.ts';

export const api = createApi({
  ...network,
  report: reportError,
  maintenance: showMaintenance,
  signedOut,
  requestId: (id) => void (client.ui.lastRequestId = id),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  key: () => crypto.randomUUID(),
  reachable: () => navigator.onLine,
  sending: showSending,
  resending: showResending,
  resendEnded: hideResending,
});
