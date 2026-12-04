import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

/**
 * The library of the browser side of WebAuthn is loaded when a passkey is
 * used, in a chunk of its own, not with the page (#482, D6): most visits
 * never use one.
 */
const library = () => import('./webauthn-library.ts');

type Api = (url: string, body?: object) => Promise<Record<string, unknown>>;

export async function addPasskey(api: Api, password: string): Promise<void> {
  const [reply, { startRegistration }] = await Promise.all([
    api('/api/passkeys/register/options', { password }),
    library(),
  ]);
  const response = await startRegistration({
    optionsJSON: reply.options as PublicKeyCredentialCreationOptionsJSON,
  });
  await api('/api/passkeys/register', { ceremony: reply.ceremony, response });
}

export async function signInWithPasskey(api: Api, remember: boolean) {
  const [reply, { startAuthentication }] = await Promise.all([
    api('/api/passkeys/login/options', {}),
    library(),
  ]);
  const response = await startAuthentication({
    optionsJSON: reply.options as PublicKeyCredentialRequestOptionsJSON,
  });
  return api('/api/passkeys/login', {
    ceremony: reply.ceremony,
    response,
    remember,
  });
}
