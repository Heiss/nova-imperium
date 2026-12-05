// The start of the page (formerly in main.ts): the password policy, a link
// to reset the password or to register with an invitation, then the state of
// a session that is still there, or the login.
import { api } from './api.ts';
import { homeSystem, login } from './logic/login.ts';
import { client } from './logic/state.svelte.ts';
import type { GameState } from './logic/types.ts';
import { forgetNews } from './news.ts';
import { render } from './render.ts';
import { session } from './session.ts';
import { apply, refresh } from './sync.ts';
import { toast } from './toast.ts';
import type { ClientPart } from './part.ts';
import { whenBack } from './maintenance.ts';
import { routeHistory } from './routing.ts';

const ui = client.ui;

async function openInvite(token: string): Promise<void> {
  // The token leaves the address bar at once (history, screenshots).
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const j = await api('/api/invite/check', { token });
    ui.invite = {
      token,
      email: String(j.email),
      galaxies: Number(j.galaxies) || 1,
    };
    ui.auth = 'register';
  } catch (e) {
    ui.auth = 'login';
    toast((e as Error).message, e as Error);
  }
}

function openReset(): boolean {
  const token = /^#reset=([\w-]{43})$/.exec(location.hash)?.[1];
  if (!token) return false;
  history.replaceState(null, '', location.pathname + location.search);
  login.resetToken = token;
  client.game = null;
  ui.auth = 'reset';
  ui.resetApp = false;
  ui.resetChecked = false;
  render(true);
  // With an authenticator app the page asks for its code too (104, #401).
  // The form is sent only after the check; a failed check is a note, and
  // the link opened again checks again (152a).
  void api('/api/password/reset/check', { token }).then(
    (j) => {
      // A later link of another reset is the one shown now.
      if (login.resetToken !== token) return;
      ui.resetApp = j.app === true;
      ui.resetChecked = true;
      render(true);
    },
    (e: unknown) => {
      if (login.resetToken !== token) return;
      toast((e as Error).message, e as Error);
    },
  );
  return true;
}

/**
 * The link of a sign-in mail (95a, #401): its code signs in this browser if
 * the sign-in began here. A refusal (another browser, text 2; an older
 * sign-in, 130b) is a note; the page then goes on as without the link.
 */
async function openCodeLink(): Promise<boolean> {
  const code = /^#code=(\d{6})/.exec(location.hash)?.[1];
  if (!code) return false;
  // The code leaves the address bar at once (history, screenshots).
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const j = await api('/api/login/code', { code, link: true });
    ui.auth = null;
    // Signed in: a reset screen open in this tab is over, so the state is taken.
    login.resetToken = null;
    apply(j.state as GameState);
    homeSystem(ui, client.game);
    return true;
  } catch (e) {
    toast((e as Error).message, e as Error);
    return false;
  }
}

/** A sign-in that waits for its code shows its step again after a reload (129a). */
async function pendingSignIn(): Promise<'code' | 'app' | null> {
  const j = await api('/api/login/pending').catch(() => null);
  if (j?.pending !== true) return null;
  return j.app === true ? 'app' : 'code';
}

/** The token of an invitation link in the address, if there is one. */
export const inviteToken = (): string | undefined =>
  /^#invite=([\w-]+)$/.exec(location.hash)?.[1];

async function loadPasswordPolicy(): Promise<void> {
  const policy = await api('/api/account/policy').catch(() => null);
  ui.webPush = policy?.webPush === true;
  const minimum = policy?.passwordMinLength;
  if (
    typeof minimum === 'number' &&
    Number.isSafeInteger(minimum) &&
    minimum > 0
  )
    ui.passwordMinLength = minimum;
}

export async function boot(): Promise<void> {
  const policy = loadPasswordPolicy();
  if (openReset()) {
    await policy;
    session.booting = false;
    render();
    return;
  }
  await policy;
  if (await openCodeLink()) {
    session.booting = false;
    render(true);
    return;
  }
  const invite = inviteToken();
  try {
    apply((await api('/api/state')) as unknown as GameState);
    homeSystem(ui, client.game);
  } catch {
    if (invite) await openInvite(invite);
    else ui.auth = await pendingSignIn();
    ui.auth ??= 'login';
  }
  session.booting = false;
  render(true);
}

/** The maintenance is over: the news may be new, and a page without a state starts again. */
export function resumeAfterMaintenance(): void {
  forgetNews();
  // Maintenance during the first load left no state: load from scratch.
  void (client.game ? refresh() : boot());
}

/** An invitation or reset link opened in a tab that is already open only changes the hash. */
export function watchLinks(): void {
  window.addEventListener('hashchange', () => {
    if (openReset()) return;
    if (/^#code=/.test(location.hash)) {
      void openCodeLink().then(() => render(true));
      return;
    }
    const token = inviteToken();
    if (!token || client.game) return;
    void openInvite(token).then(() => render(true));
  });
}

/**
 * The parts that join boot with other modules (#614): the end of a
 * maintenance, the history with an invitation link, the links of an open tab
 * and the load of the state itself, which starts last.
 */
export const clientPart: readonly ClientPart[] = [
  {
    order: 40,
    name: 'maintenance',
    start: () => whenBack(resumeAfterMaintenance),
  },
  {
    order: 60,
    name: 'routing',
    start: () => routeHistory(() => !!inviteToken()),
  },
  { order: 70, name: 'links', start: watchLinks },
  { order: 90, name: 'boot', start: () => void boot() },
];
