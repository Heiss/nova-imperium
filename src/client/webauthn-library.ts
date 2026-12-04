// The two calls of the browser side of WebAuthn that the page uses, in a file
// of its own so that the chunk the library comes in has a name (#482, D6):
// `passkeys.ts` imports it when a passkey is used.
export {
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
