// The token of the GitHub App at rest (#549): only the secret of the server
// opens it; a wrong secret or a changed value opens nothing.
import { createCipheriv, hkdfSync } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
  const folder = () => mkdtempSync(path.join(tmpdir(), 'nova-key-'));

  it('is made once, random, readable by the server only, and read again', () => {
    const dir = folder();
    const key = tokenKey(dir);
    expect(key).toMatch(/^[\w-]{43}$/);
    expect(tokenKey(dir)).toBe(key);
    const file = path.join(dir, KEY_FILE);
    // The mode of the file that was read, by its descriptor (no second look by name).
    const fd = openSync(file, 'r');
    try {
      expect(fstatSync(fd).mode & 0o777).toBe(0o600);
    } finally {
      closeSync(fd);
    }
    expect(tokenKey(folder())).not.toBe(key);
    // The folder is made when it is missing.
    const deeper = path.join(folder(), 'a', 'b');
    expect(tokenKey(deeper)).toMatch(/^[\w-]{43}$/);
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the key of the first of two calls at once and leaves no draft (CodeQL)', () => {
    const dir = folder();
    const keys = [tokenKey(dir), tokenKey(dir), tokenKey(dir)];
    expect(new Set(keys).size).toBe(1);
    expect(readdirSync(dir)).toEqual([KEY_FILE]);
    // A key that is there is never replaced, also with a trailing line.
    writeFileSync(path.join(dir, KEY_FILE), `${'k'.repeat(43)}\n`);
    expect(tokenKey(dir)).toBe('k'.repeat(43));
    expect(readdirSync(dir)).toEqual([KEY_FILE]);
  });

  it('refuses an empty or broken file and never overwrites it', () => {
    const dir = folder();
    const file = path.join(dir, KEY_FILE);
    for (const text of [
      '',
      'short',
      `${'k'.repeat(44)}`,
      'k'.repeat(42) + '!',
    ]) {
      writeFileSync(file, text);
      expect(() => tokenKey(dir)).toThrow(
        `${file} must hold the key of the GitHub token: 43 characters of base64url.`,
      );
      expect(readFileSync(file, 'utf8')).toBe(text);
      expect(readdirSync(dir)).toEqual([KEY_FILE]);
    }
  });

  it('throws another error of the file system and still removes the draft', () => {
    const dir = folder();
    // The name of the key is a folder: the link fails, not with EEXIST.
    mkdirSync(path.join(dir, KEY_FILE, 'x'), { recursive: true });
    expect(() => tokenKey(dir)).toThrow();
    expect(readdirSync(dir)).toEqual([KEY_FILE]);
  });
});
