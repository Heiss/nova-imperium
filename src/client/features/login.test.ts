import { MAX_PLANET_NAME } from '../../core/planet-name.ts';
import { PLANET_NAME_ERROR } from '../../core/planet-name-texts.ts';
import { MAX_PLAYER_NAME } from '../../core/player-name.ts';
import { PLAYER_NAME_ERROR } from '../../core/player-name-texts.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { login } from '../logic/login.ts';
import { client } from '../logic/state.svelte.ts';
import type { GameState } from '../logic/types.ts';
import { clientFeature } from './login.ts';
import { fakeCtx } from './test-ctx.ts';

vi.mock('../passkeys.ts', () => ({
  signInWithPasskey: vi.fn(async () => ({ state: { me: { name: 'Pass' } } })),
}));

let fields: Record<
  string,
  { value?: string; checked?: boolean; focus?: () => void }
>;

beforeEach(() => {
  fields = {};
  vi.stubGlobal('document', {
    querySelector: (sel: string) => fields[sel] ?? null,
  });
  Object.assign(login, { remember: false, resetToken: null });
  Object.assign(client.ui, { auth: 'login', invite: null });
  client.game = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
  client.game = null;
});

const forms = (context = fakeCtx()) => clientFeature.forms(context);
const acts = (context = fakeCtx()) => clientFeature.acts(context);

/** The state an answer of the server brings; `apply` of the frame takes it over. */
const state = (planet = { g: 3, s: 7 }): GameState =>
  ({ me: { name: 'Anna' }, planet }) as unknown as GameState;

describe('the login', () => {
  it('sends the name, the password and the wish to stay logged in, and shows the game', async () => {
    fields['#a_name'] = { value: 'Anna' };
    fields['#a_pw'] = { value: 'geheim' };
    fields['#remember-login'] = { checked: true };
    const context = fakeCtx({
      api: vi.fn(async () => ({ state: state() })),
      apply: vi.fn((s: GameState) => void (client.game = s)),
    });
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalledWith('/api/login', {
      name: 'Anna',
      password: 'geheim',
      remember: true,
    });
    expect(client.ui.auth).toBeNull();
    // The Sternenkarte opens at the home system.
    expect([client.ui.gal, client.ui.sys]).toEqual([3, 7]);
    expect(context.render).toHaveBeenCalledWith(true);
    expect(context.toast).not.toHaveBeenCalled();
  });

  it('asks for the code of the mail when the server asks for it, and sends the code alone (129a, #401)', async () => {
    fields['#remember-login'] = { checked: true };
    const context = fakeCtx({ api: vi.fn(async () => ({ code: true })) });
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalledWith(
      '/api/login',
      expect.objectContaining({ remember: true }),
    );
    expect(client.ui.auth).toBe('code');
    expect(context.apply).not.toHaveBeenCalled();

    fields['#login_code'] = { value: '123456' };
    const code = fakeCtx({
      api: vi.fn(async () => ({ state: state() })),
      apply: vi.fn(),
    });
    await forms(code).codeform!();
    // The sign-in and the wish to stay logged in are in the cookie.
    expect(code.api).toHaveBeenCalledWith('/api/login/code', {
      code: '123456',
    });
    expect(client.ui.auth).toBeNull();
  });

  it('asks for a new code of the sign-in under way, and shows a refusal (101b, #401)', async () => {
    client.ui.auth = 'code';
    const context = fakeCtx({ api: vi.fn(async () => ({ ok: true })) });
    await acts(context).resendcode!();
    expect(context.api).toHaveBeenCalledWith('/api/login/resend', {});
    expect(context.toast).not.toHaveBeenCalled();
    expect(client.ui.auth).toBe('code');
    const refused = fakeCtx({
      api: vi.fn(async () => {
        throw new Error('Der Anmeldecode ist ungültig oder abgelaufen.');
      }),
    });
    await acts(refused).resendcode!();
    expect(refused.toast).toHaveBeenCalledWith(
      'Der Anmeldecode ist ungültig oder abgelaufen.',
      expect.objectContaining({
        message: 'Der Anmeldecode ist ungültig oder abgelaufen.',
      }),
    );
  });

  it('asks for the code of the authenticator app when the server asks for it (102a, #401)', async () => {
    const context = fakeCtx({ api: vi.fn(async () => ({ app: true })) });
    await forms(context).authform!();
    expect(client.ui.auth).toBe('app');
    expect(context.apply).not.toHaveBeenCalled();
    fields['#login_code'] = { value: '654321' };
    const code = fakeCtx({
      api: vi.fn(async () => ({ state: state() })),
      apply: vi.fn(),
    });
    await forms(code).codeform!();
    expect(code.api).toHaveBeenCalledWith('/api/login/code', {
      code: '654321',
    });
    expect(client.ui.auth).toBeNull();
  });

  it('ends the sign-in with the app when going back to the login (#401)', async () => {
    client.ui.auth = 'app';
    const context = fakeCtx({ api: vi.fn(async () => ({ ok: true })) });
    await acts(context).authback!();
    expect(context.api).toHaveBeenCalledWith('/api/login/cancel', {});
    expect(client.ui.auth).toBe('login');
  });

  it('shows a refusal as a note and stays on the screen', async () => {
    const context = fakeCtx({
      api: vi.fn(async () => {
        throw new Error('Falsches Passwort.');
      }),
    });
    await forms(context).authform!();
    expect(context.toast).toHaveBeenCalledWith(
      'Falsches Passwort.',
      expect.objectContaining({ message: 'Falsches Passwort.' }),
    );
    expect(context.render).not.toHaveBeenCalled();
    expect(client.ui.auth).toBe('login');
  });

  it('logs in by passkey with the chosen wish and shows the game', async () => {
    const context = fakeCtx({ apply: vi.fn() });
    await acts(context).passkeyLogin!();
    expect(client.ui.auth).toBeNull();
    expect(context.apply).toHaveBeenCalledWith({ me: { name: 'Pass' } });
    expect(context.render).toHaveBeenCalledWith(true);
  });
});

describe('the registration', () => {
  it('sends the token of the invitation with the planet and the galaxy, welcomes the player and drops the invitation', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 2 },
    });
    fields['#a_name'] = { value: 'Anna' };
    fields['#a_pw'] = { value: 'geheim' };
    fields['#a_planet'] = { value: 'Heimat' };
    fields['#a_gal'] = { value: '2' };
    const context = fakeCtx({
      api: vi.fn(async () => ({ state: state({ g: 2, s: 5 }) })),
      apply: vi.fn((s: GameState) => void (client.game = s)),
    });
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalledWith('/api/register', {
      name: 'Anna',
      password: 'geheim',
      remember: false,
      token: 'tok',
      planet: 'Heimat',
      gal: '2',
    });
    expect(client.ui.invite).toBeNull();
    expect(context.toast).toHaveBeenCalledWith(
      expect.stringMatching(/^Willkommen, Anna! Dein Planet liegt bei /),
    );
  });

  it('asks the new player to log in when the server wants a login after the registration', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    // A name the check of the server takes (#581).
    fields['#a_name'] = { value: 'Anna' };
    const context = fakeCtx({
      api: vi.fn(async () => ({ loginRequired: true })),
    });
    await forms(context).authform!();
    expect(client.ui.auth).toBe('login');
    expect(client.ui.invite).toBeNull();
    expect(context.toast).toHaveBeenCalledWith(
      'Konto erstellt. Melde dich jetzt an.',
    );
  });
});

describe('the name at the registration (#581)', () => {
  it('is refused before sending when it is shorter than the server takes, with its words', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    fields['#a_name'] = { value: ' A ' };
    fields['#a_pw'] = { value: 'geheim' };
    const context = fakeCtx();
    await forms(context).authform!();
    expect(context.api).not.toHaveBeenCalled();
    expect(context.toast).toHaveBeenCalledWith(PLAYER_NAME_ERROR.short);
    expect(client.ui.auth).toBe('register');
  });

  it('lets a name of the shortest length through, and a login is not checked', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    fields['#a_name'] = { value: 'Ab' };
    const context = fakeCtx({
      api: vi.fn(async () => ({ loginRequired: true })),
    });
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalledTimes(1);
    Object.assign(client.ui, { auth: 'login', invite: null });
    fields['#a_name'] = { value: 'A' };
    const login = fakeCtx({ api: vi.fn(async () => ({})) });
    await forms(login).authform!();
    expect(login.api).toHaveBeenCalledWith(
      '/api/login',
      expect.objectContaining({ name: 'A' }),
    );
  });
});

describe('the name at the registration is cleaned as on the server (review of #663)', () => {
  it('refuses a name whose invisible characters leave less than the shortest, as the server does', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    // The zero-width space, the soft hyphen and a right-to-left mark stay in
    // the field, the server takes them out: the verdict must be the same.
    for (const typed of ['A\u200b', 'A\u00ad', '\u202eA']) {
      fields['#a_name'] = { value: typed };
      const context = fakeCtx();
      await forms(context).authform!();
      expect(context.api, typed).not.toHaveBeenCalled();
      expect(context.toast, typed).toHaveBeenCalledWith(
        PLAYER_NAME_ERROR.short,
      );
    }
  });
});

describe('the too long names at the registration (#581)', () => {
  it('refuses a too long name and a too long planet name before sending, with their words', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    fields['#a_name'] = { value: 'x'.repeat(MAX_PLAYER_NAME + 1) };
    const context = fakeCtx();
    await forms(context).authform!();
    fields['#a_name'] = { value: 'Anna' };
    fields['#a_planet'] = { value: 'y'.repeat(MAX_PLANET_NAME + 1) };
    await forms(context).authform!();
    expect(context.api).not.toHaveBeenCalled();
    expect(context.toast).toHaveBeenNthCalledWith(1, PLAYER_NAME_ERROR.long);
    expect(context.toast).toHaveBeenNthCalledWith(2, PLANET_NAME_ERROR.long);
  });

  it('counts grapheme clusters as the server does: 11 emoji go, 21 do not (#581)', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    const smile = '\u{1F600}';
    fields['#a_name'] = { value: smile.repeat(21) };
    const context = fakeCtx();
    await forms(context).authform!();
    expect(context.api).not.toHaveBeenCalled();
    expect(context.toast).toHaveBeenCalledWith(PLAYER_NAME_ERROR.long);
    fields['#a_name'] = { value: smile.repeat(11) };
    fields['#a_planet'] = { value: 'e\u0301'.repeat(20) };
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalled();
  });

  it('takes an empty planet name as the default one', async () => {
    Object.assign(client.ui, {
      auth: 'register',
      invite: { token: 'tok', email: 'a@b.de', galaxies: 1 },
    });
    fields['#a_name'] = { value: 'Anna' };
    fields['#a_planet'] = { value: '  ' };
    const context = fakeCtx({
      api: vi.fn(async () => ({ loginRequired: true })),
    });
    await forms(context).authform!();
    expect(context.api).toHaveBeenCalledTimes(1);
  });
});

describe('the screens', () => {
  it('goes to „Passwort vergessen“, switches between login and registration, and back', () => {
    const context = fakeCtx();
    acts(context).forgot!();
    expect(client.ui.auth).toBe('forgot');
    client.ui.auth = 'login';
    acts(context).authswitch!();
    expect(client.ui.auth).toBe('register');
    acts(context).authswitch!();
    expect(client.ui.auth).toBe('login');
    expect(context.render).toHaveBeenCalledTimes(3);
  });

  it('forgets the reset link when going back to the login', async () => {
    Object.assign(login, { resetToken: 't' });
    client.ui.auth = 'reset';
    const context = fakeCtx();
    await acts(context).authback!();
    expect(login).toMatchObject({ resetToken: null });
    expect(client.ui.auth).toBe('login');
    // No sign-in by code was under way.
    expect(context.api).not.toHaveBeenCalled();
  });

  it('ends the sign-in under way when going back from the code step, then shows the login (#401)', async () => {
    client.ui.auth = 'code';
    let answer: () => void = () => undefined;
    const context = fakeCtx({
      api: vi.fn(
        () =>
          new Promise<Record<string, unknown>>((_, refuse) => {
            answer = () => refuse(new Error('weg'));
          }),
      ),
    });
    const back = acts(context).authback!();
    // The login waits for the answer of the server.
    expect(client.ui.auth).toBe('code');
    answer();
    await back;
    expect(context.api).toHaveBeenCalledWith('/api/login/cancel', {});
    expect(client.ui.auth).toBe('login');
    // A failed cancel is no note: the cookie ends with its ten minutes.
    expect(context.toast).not.toHaveBeenCalled();
  });

  it('asks for the link, then shows the login with the same answer for every address', async () => {
    fields['#recovery_email'] = { value: 'a@b.de' };
    client.ui.auth = 'forgot';
    const context = fakeCtx();
    await forms(context).forgotform!();
    expect(context.api).toHaveBeenCalledWith('/api/password/forgot', {
      email: 'a@b.de',
    });
    expect(client.ui.auth).toBe('login');
    expect(context.toast).toHaveBeenCalledWith(
      'Falls die Adresse hinterlegt ist, erhältst du einen Link per E-Mail.',
    );
  });
});

describe('the new password', () => {
  it('sets it with the token of the link and goes back to the login', async () => {
    login.resetToken = 'tok';
    client.ui.resetChecked = true;
    fields['#pw_next'] = { value: 'neu12345' };
    fields['#pw_confirm'] = { value: '' };
    const context = fakeCtx();
    await forms(context).resetform!();
    expect(context.api).toHaveBeenCalledWith('/api/password/reset', {
      password: 'neu12345',
      token: 'tok',
    });
    expect(login.resetToken).toBeNull();
    expect(client.game).toBeNull();
    expect(client.ui.auth).toBe('login');
    expect(context.toast).toHaveBeenCalledWith(
      'Passwort gespeichert. Melde dich mit deinem neuen Passwort an.',
    );
  });

  it('sends the code of the app with the new password when the account has one (104, #401)', async () => {
    login.resetToken = 'tok';
    client.ui.resetApp = true;
    client.ui.resetChecked = true;
    fields['#pw_next'] = { value: 'neu12345' };
    fields['#reset_code'] = { value: '123456' };
    const context = fakeCtx();
    await forms(context).resetform!();
    expect(context.api).toHaveBeenCalledWith('/api/password/reset', {
      password: 'neu12345',
      token: 'tok',
      code: '123456',
    });
    client.ui.resetApp = false;
    client.ui.resetChecked = false;
  });

  it('sends nothing before the server checked the link (152a, #401)', async () => {
    login.resetToken = 'tok';
    client.ui.resetChecked = false;
    fields['#pw_next'] = { value: 'neu12345' };
    const context = fakeCtx();
    await forms(context).resetform!();
    expect(context.api).not.toHaveBeenCalled();
    expect(login.resetToken).toBe('tok');
    login.resetToken = null;
  });

  it('changes the password of the options with the old one and refuses two different new ones without a request', async () => {
    fields['#pw_current'] = { value: 'alt' };
    fields['#pw_next'] = { value: 'neu12345' };
    const focus = vi.fn();
    fields['#pw_confirm'] = { value: 'anders', focus };
    const context = fakeCtx();
    await forms(context).passwordform!();
    expect(context.api).not.toHaveBeenCalled();
    expect(context.toast).toHaveBeenCalledWith(
      'Die neuen Passwörter stimmen nicht überein.',
      true,
    );
    // The field of the confirmation gets the focus.
    expect(focus).toHaveBeenCalled();

    fields['#pw_confirm'] = { value: 'neu12345' };
    await forms(context).passwordform!();
    expect(context.api).toHaveBeenCalledWith('/api/password/change', {
      password: 'neu12345',
      current: 'alt',
      confirmation: 'neu12345',
    });
  });
});
