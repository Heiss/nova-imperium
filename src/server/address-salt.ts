// The secret salt of the account watch (#540, [V] as the issue proposes):
// the keyed hashes of the addresses, sessions and devices use it, so the
// database alone does not give the addresses back. It lives in a file of
// its own beside the database, created at the first start, readable only by
// the user of the server; the copies the server makes of the database do
// not hold it (a backup of the whole volume does).
import { randomBytes } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** The file of the salt in the data directory. */
export const SALT_FILE = 'address-salt';

/** The bytes of a new salt. */
const SALT_BYTES = 32;

/**
 * Creates the salt file when it is missing: written to a file of its own
 * first and then linked to its name, which refuses to replace a salt that is
 * there. So a crash leaves no half file, and a second start at the same
 * moment keeps the salt of the first (EEXIST).
 */
export function createSalt(dataDir: string, file: string): void {
  mkdirSync(dataDir, { recursive: true });
  const draft = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
  writeFileSync(draft, `${randomBytes(SALT_BYTES).toString('hex')}\n`, {
    mode: 0o600,
  });
  try {
    linkSync(draft, file);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'))
      throw error;
  } finally {
    rmSync(draft);
  }
}

/**
 * The salt of the server: read from <dataDir>/address-salt, created there
 * with 32 random bytes (mode 0600) when it is missing. A file that holds no
 * hexadecimal salt of 32 bytes, an empty one too, stops the start.
 */
export function addressSalt(dataDir: string): Buffer {
  const file = path.join(dataDir, SALT_FILE);
  createSalt(dataDir, file);
  const salt = readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(salt))
    throw new Error(
      `${file} must hold the salt of the account watch: 64 hexadecimal characters.`,
    );
  return Buffer.from(salt, 'hex');
}
