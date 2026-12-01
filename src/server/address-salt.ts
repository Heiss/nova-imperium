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

/** The text of a file, or undefined when it is not there. */
function readIfThere(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Creates the salt file whole: written to a file of its own first and then
 * linked to its name, so a crash leaves no half file and a second start at
 * the same moment reads the salt of the first (EEXIST).
 */
export function createSalt(dataDir: string, file: string): void {
  mkdirSync(dataDir, { recursive: true });
  const draft = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
  writeFileSync(draft, `${randomBytes(SALT_BYTES).toString('hex')}\n`, {
    mode: 0o600,
    flag: 'wx',
  });
  try {
    linkSync(draft, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    rmSync(draft, { force: true });
  }
}

/**
 * The salt of the server: read from <dataDir>/address-salt, or created there
 * with 32 random bytes (mode 0600) when it is missing. A file that holds no
 * hexadecimal salt of 32 bytes, an empty one too, stops the start.
 */
export function addressSalt(dataDir: string): Buffer {
  const file = path.join(dataDir, SALT_FILE);
  let text = readIfThere(file);
  if (text === undefined) {
    createSalt(dataDir, file);
    text = readFileSync(file, 'utf8');
  }
  const salt = text.trim();
  if (!/^[0-9a-f]{64}$/.test(salt))
    throw new Error(
      `${file} must hold the salt of the account watch: 64 hexadecimal characters.`,
    );
  return Buffer.from(salt, 'hex');
}
