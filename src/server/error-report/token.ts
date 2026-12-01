// The token of the GitHub App, encrypted at rest (#549; owner, 2026-11-30:
// stored encrypted, never shown, used only for error reports). AES-256-GCM
// with a key derived by HKDF from a random key the server makes once in its
// data folder (owner, 2026-12-01, with the device flow: the App has no
// client secret on the server any more): a database without that file holds
// no usable token, and a new file asks for a new connection.
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** The file of the key in the data folder. */
export const KEY_FILE = 'github-token.key';

/** A key: 32 random bytes as base64url, 43 characters. */
const KEY = /^[\w-]{43}$/;

/**
 * Makes the key file when it is missing: written to a draft of its own first
 * (mode 0600) and then linked to its name, which never replaces a key that
 * is there. A crash leaves no half file, and a second call at the same moment
 * keeps the key of the first (EEXIST); the draft always goes.
 */
function createKey(dir: string, file: string): void {
  mkdirSync(dir, { recursive: true });
  const draft = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
  writeFileSync(draft, randomBytes(32).toString('base64url'), { mode: 0o600 });
  try {
    linkSync(draft, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    rmSync(draft);
  }
}

/**
 * The key of the data folder `dir`, made at the first call; readable by the
 * server only. A file that holds no key, an empty one too, is refused and
 * never overwritten.
 */
export function tokenKey(dir: string): string {
  const file = path.join(dir, KEY_FILE);
  createKey(dir, file);
  const key = readFileSync(file, 'utf8').trim();
  if (!KEY.test(key))
    throw new Error(
      `${file} must hold the key of the GitHub token: 43 characters of base64url.`,
    );
  return key;
}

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
