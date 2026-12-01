// The salt of the account watch (#540): created once beside the database,
// readable only by the user of the server, refused when it is broken.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addressSalt, SALT_FILE } from './address-salt.ts';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'salt-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the salt of the account watch', () => {
  it('is created at the first start with 32 random bytes, mode 0600, and read again after', () => {
    const data = path.join(folder, 'data');
    const salt = addressSalt(data);
    expect(salt).toHaveLength(32);
    const file = path.join(data, SALT_FILE);
    expect(readFileSync(file, 'utf8')).toBe(`${salt.toString('hex')}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(addressSalt(data)).toEqual(salt);
    expect(addressSalt(path.join(folder, 'other'))).not.toEqual(salt);
  });

  it('reads a salt the operator wrote, with spaces around it', () => {
    writeFileSync(path.join(folder, SALT_FILE), ` ${'ab'.repeat(32)} \n`);
    expect(addressSalt(folder)).toEqual(Buffer.alloc(32, 0xab));
  });

  it('stops the start on a broken salt or a file it cannot read', () => {
    for (const text of [
      '',
      'ab'.repeat(31),
      'AB'.repeat(32),
      `${'ab'.repeat(32)}0`,
      'zz'.repeat(32),
    ]) {
      writeFileSync(path.join(folder, SALT_FILE), text);
      expect(() => addressSalt(folder), text).toThrow(
        `${path.join(folder, SALT_FILE)} must hold the salt of the account watch: 64 hexadecimal characters.`,
      );
    }
    rmSync(path.join(folder, SALT_FILE));
    mkdirSync(path.join(folder, SALT_FILE));
    expect(() => addressSalt(folder)).toThrow(/EISDIR/);
  });
});
