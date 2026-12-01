// The token of the GitHub App, encrypted at rest (#549; owner, 2026-11-30:
// stored encrypted, never shown, used only for error reports). AES-256-GCM
// with a key derived by HKDF from the client secret of the App, which only
// the server knows (its secret file) [V]: a database without the secret file
// holds no usable token, and a new client secret asks for a new connection.
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const INFO = 'nova-imperium error reports: github token';
const SALT = 'nova-imperium';

const keyOf = (secret: string): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, SALT, INFO, 32));

/** The text encrypted with the secret: nonce, tag and cipher text, base64url, joined by dots. */
export function seal(text: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([cipher.update(text), cipher.final()]);
  return [iv, cipher.getAuthTag(), body]
    .map((b) => b.toString('base64url'))
    .join('.');
}

/** The text of a sealed value, or null when the secret or the value does not fit. */
export function unseal(sealed: string, secret: string): string | null {
  // A value of other than three parts fails in the decipher below.
  const [iv, tag, body] = sealed
    .split('.')
    .map((p) => Buffer.from(p, 'base64url'));
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyOf(secret), iv!);
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(body!), decipher.final()]).toString();
  } catch {
    return null;
  }
}
