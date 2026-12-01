// The token of the GitHub App at rest (#549): only the secret of the server
// opens it; a wrong secret or a changed value opens nothing.
import { createCipheriv, hkdfSync } from 'node:crypto';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KEY_FILE, seal, tokenKey, unseal } from './token.ts';

describe('the sealed token (#549)', () => {
  it('opens with its secret only', () => {
    const sealed = seal('ghu_secretToken123', 'client-secret');
    expect(sealed).not.toContain('ghu_secretToken123');
    expect(sealed.split('.')).toHaveLength(3);
    expect(unseal(sealed, 'client-secret')).toBe('ghu_secretToken123');
    expect(unseal(sealed, 'other-secret')).toBeNull();
  });

  it('differs each time, for the same text', () => {
    expect(seal('x', 's')).not.toBe(seal('x', 's'));
  });

  it('opens nothing that was changed or is no sealed value', () => {
    const [iv, tag, body] = seal('token', 's').split('.');
    const flip = (b: string) => (b[0] === 'A' ? 'B' : 'A') + b.slice(1);
    expect(unseal([iv, tag, flip(body!)].join('.'), 's')).toBeNull();
    expect(unseal([iv, flip(tag!), body].join('.'), 's')).toBeNull();
    expect(unseal('a.b', 's')).toBeNull();
    expect(unseal('a.b.c.d', 's')).toBeNull();
    expect(unseal('', 's')).toBeNull();
  });

  it('keeps its key: a value sealed by an earlier version still opens', () => {
    // The derivation is fixed: changing it would make every stored token
    // unreadable. A value made here by hand with the same derivation opens.
    const key = Buffer.from(
      hkdfSync(
        'sha256',
        'client-secret',
        'nova-imperium',
        'nova-imperium error reports: github token',
        32,
      ),
    );
    const iv = Buffer.alloc(12, 7);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update('ghu_ä'), cipher.final()]);
    const sealed = [iv, cipher.getAuthTag(), body]
      .map((b) => b.toString('base64url'))
      .join('.');
    expect(unseal(sealed, 'client-secret')).toBe('ghu_ä');
    expect(unseal(seal('ghu_ä', 'client-secret'), 'client-secret')).toBe(
      'ghu_ä',
    );
  });
});

describe('the key of the data folder (#549; owner, 2026-12-01)', () => {
  it('is made once, random, readable by the server only, and read again', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nova-key-'));
    const key = tokenKey(dir);
    expect(key).toMatch(/^[\w-]{43}$/);
    expect(tokenKey(dir)).toBe(key);
    const file = path.join(dir, KEY_FILE);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    writeFileSync(file, ' other-key\n');
    expect(tokenKey(dir)).toBe('other-key');
    expect(tokenKey(mkdtempSync(path.join(tmpdir(), 'nova-key-')))).not.toBe(
      key,
    );
    rmSync(dir, { recursive: true, force: true });
  });
});
