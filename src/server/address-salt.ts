// The secret salt of the account watch (#540, [V] as the issue proposes):
// the keyed hashes of the addresses, sessions and devices use it, so the
// database alone does not give the addresses back. It lives in a file of
// its own beside the database, created at the first start, readable only by
// the user of the server; a backup of the database does not hold it.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The file of the salt in the data directory. */
export const SALT_FILE = 'address-salt';

/** The bytes of a new salt. */
const SALT_BYTES = 32;

/**
 * The salt of the server: read from <dataDir>/address-salt, or created there
 * with 32 random bytes (mode 0600) when it is missing. A file that holds no
 * hexadecimal salt of 32 bytes stops the start.
 */
export function addressSalt(dataDir: string): Buffer {
  const file = path.join(dataDir, SALT_FILE);
  let text: string;
  try {
    text = readFileSync(file, 'utf8').trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    mkdirSync(dataDir, { recursive: true });
    text = randomBytes(SALT_BYTES).toString('hex');
    writeFileSync(file, `${text}\n`, { mode: 0o600, flag: 'wx' });
  }
  if (!/^[0-9a-f]{64}$/.test(text))
    throw new Error(
      `${file} must hold the salt of the account watch: 64 hexadecimal characters.`,
    );
  return Buffer.from(text, 'hex');
}
