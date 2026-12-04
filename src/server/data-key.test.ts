// The key of the data (#620, owner, 2026-12-01): the secrets in the database
// (TOTP secrets, the VAPID private key, the auth secret of a push device) are
// sealed with AES-256-GCM under a key from a file that is never stored in
// the data folder; a backup of the data alone gives none of them away.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createVault,
  noVault,
  parseDataKey,
  SEALED,
  SealedValueRefused,
} from './data-key.ts';

const key = (): Buffer => randomBytes(32);

describe('the key file', () => {
  it('holds 32 bytes as base64, with or without a line break around them', () => {
    const raw = key();
    expect(parseDataKey(raw.toString('base64'))?.equals(raw)).toBe(true);
    expect(parseDataKey(` ${raw.toString('base64')}\n`)?.equals(raw)).toBe(
      true,
    );
  });

  it('refuses an empty key, a short one and text that is no base64', () => {
    for (const text of [
      '',
      'abc',
      randomBytes(31).toString('base64'),
      randomBytes(33).toString('base64'),
      '!'.repeat(44),
    ])
      expect(parseDataKey(text), text).toBeNull();
  });
});

describe('the vault', () => {
  it('seals a text and opens it again, for its place only', () => {
    const vault = createVault(key());
    const sealed = vault.seal('JBSWY3DPEHPK3PXP', 'totp:u_Anna');
    expect(sealed.startsWith(SEALED)).toBe(true);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(vault.open(sealed, 'totp:u_Anna')).toBe('JBSWY3DPEHPK3PXP');
    // A sealed secret moved to another account or column does not open.
    expect(() => vault.open(sealed, 'totp:u_Bert')).toThrow();
    expect(() => vault.open(sealed, 'push_keys:1')).toThrow();
  });

  it('seals the same text differently each time', () => {
    const vault = createVault(key());
    expect(vault.seal('x', 'a')).not.toBe(vault.seal('x', 'a'));
  });

  it('does not open with another key, and refuses a changed text', () => {
    const sealed = createVault(key()).seal('geheim', 'a');
    expect(() => createVault(key()).open(sealed, 'a')).toThrow(
      SealedValueRefused,
    );
    // A place that is not the one it was sealed for opens nothing either, and no text of the cipher is passed on.
    expect(() => createVault(key()).open(sealed, 'b')).toThrow(
      'A sealed value does not open.',
    );
    const vault = createVault(key());
    const mine = vault.seal('geheim', 'a');
    const bytes = Buffer.from(mine.slice(SEALED.length), 'base64url');
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
    expect(() => vault.open(SEALED + bytes.toString('base64url'), 'a')).toThrow(
      SealedValueRefused,
    );
    expect(() => vault.open(SEALED + 'AAAA', 'a')).toThrow();
  });

  it('knows a sealed text from a plain one, and hands a plain one back as it is (not yet sealed, #620)', () => {
    const vault = createVault(key());
    expect(vault.isSealed(vault.seal('x', 'a'))).toBe(true);
    expect(vault.isSealed('JBSWY3DPEHPK3PXP')).toBe(false);
    expect(vault.open('JBSWY3DPEHPK3PXP', 'a')).toBe('JBSWY3DPEHPK3PXP');
  });
});

describe('the vault of a context without a key', () => {
  it('seals nothing and opens no sealed value, but hands a plain one back', () => {
    expect(() => noVault.seal('x', 'a')).toThrow('The data key is not loaded.');
    expect(() => noVault.open(SEALED + 'AAAA', 'a')).toThrow(
      'The data key is not loaded.',
    );
    expect(noVault.open('plain', 'a')).toBe('plain');
    expect(noVault.isSealed(SEALED + 'x')).toBe(true);
    expect(noVault.isSealed('x')).toBe(false);
  });
});
