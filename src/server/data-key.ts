// The key of the data (#620, owner, 2026-12-01): the secrets of the database
// are sealed with AES-256-GCM under a key from a file, so a backup of the
// data alone gives none of them away. A sealed text is `enc:v1:` and the
// base64url of the nonce, the cipher text and the tag; the place of the
// secret (`totp:<account>`) is authenticated with it, so a sealed secret
// moved to another place does not open.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** The start of a sealed text; a text without it is not sealed yet. */
export const SEALED = 'enc:v1:';
const NONCE = 12;
const TAG = 16;
const KEY_BYTES = 32;

export interface Vault {
  /** Seals `text` for its `place`. */
  seal(text: string, place: string): string;
  /** The text of a sealed value; a plain value is returned as it is. Throws for a changed or foreign one. */
  open(stored: string, place: string): string;
  isSealed(stored: string): boolean;
}

/** The key of a key file: 32 bytes as base64, null for anything else. */
export function parseDataKey(text: string): Buffer | null {
  const trimmed = text.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) return null;
  const key = Buffer.from(trimmed, 'base64');
  return key.length === KEY_BYTES ? key : null;
}

export function createVault(key: Buffer): Vault {
  const isSealed = (stored: string): boolean => stored.startsWith(SEALED);
  return {
    isSealed,
    seal(text, place) {
      const nonce = randomBytes(NONCE);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(Buffer.from(place));
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      const sealed = Buffer.concat([nonce, body, cipher.getAuthTag()]);
      return SEALED + sealed.toString('base64url');
    },
    open(stored, place) {
      if (!isSealed(stored)) return stored;
      const bytes = Buffer.from(stored.slice(SEALED.length), 'base64url');
      if (bytes.length < NONCE + TAG)
        throw new Error('A sealed value is cut off.');
      try {
        const decipher = createDecipheriv(
          'aes-256-gcm',
          key,
          bytes.subarray(0, NONCE),
        );
        decipher.setAAD(Buffer.from(place));
        decipher.setAuthTag(bytes.subarray(bytes.length - TAG));
        return Buffer.concat([
          decipher.update(bytes.subarray(NONCE, bytes.length - TAG)),
          decipher.final(),
        ]).toString('utf8');
      } catch {
        // Whatever the cause (the key, the place, a changed value), the text
        // of the failure of the cipher is not passed on.
        throw new SealedValueRefused('A sealed value does not open.');
      }
    },
  };
}

/**
 * The vault of a context made without a key (tools and tests that touch no
 * secret): any use fails, so no secret is ever sealed under a default key (#620).
 */
export const noVault: Vault = {
  isSealed: (stored) => stored.startsWith(SEALED),
  seal() {
    throw new Error('The data key is not loaded.');
  },
  open(stored) {
    if (!stored.startsWith(SEALED)) return stored;
    throw new Error('The data key is not loaded.');
  },
};

/** A sealed value that does not open with this key and place (a wrong or new key file, or a value that was changed). */
export class SealedValueRefused extends Error {}

/** The data key opens nothing of what the database holds: a wrong or a new key file (#620). */
export class WrongDataKey extends Error {}
