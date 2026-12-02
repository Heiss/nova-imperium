// The salt of the account watch (#540): a salt that is there already is no
// error (EEXIST), any other error of the link stops the start and leaves no
// draft behind. The link is the one call of the file that cannot be made to
// fail by the files of a test, so it is replaced.
import { linkSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSalt, SALT_FILE } from './address-salt.ts';

vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  return { ...real, linkSync: vi.fn(real.linkSync) };
});

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'salt-link-'));
});
afterEach(() => {
  vi.mocked(linkSync).mockReset();
  rmSync(folder, { recursive: true, force: true });
});

const file = (): string => path.join(folder, SALT_FILE);

describe('the link of a new salt file (#540, review)', () => {
  it('lets an EEXIST pass, whatever else the error says', () => {
    vi.mocked(linkSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    });
    expect(() => createSalt(folder, file())).not.toThrow();
    expect(readdirSync(folder)).toEqual([]);
  });

  it('stops for an error with another code, one with no code and one that is no error, without a draft', () => {
    const other = Object.assign(new Error('cross-device'), { code: 'EXDEV' });
    for (const thrown of [other, new Error('no code'), 'not an error']) {
      vi.mocked(linkSync).mockImplementationOnce(() => {
        throw thrown;
      });
      let caught: unknown;
      try {
        createSalt(folder, file());
      } catch (error) {
        caught = error;
      }
      // The very thing that was thrown, not another error that names it.
      expect(caught).toBe(thrown);
      expect(readdirSync(folder)).toEqual([]);
    }
  });
});
