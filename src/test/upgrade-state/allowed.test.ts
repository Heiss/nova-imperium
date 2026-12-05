import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOWED, readDeclared, slugOf } from './allowed.ts';

const folderWith = (files: Record<string, unknown>): string => {
  const folder = mkdtempSync(path.join(tmpdir(), 'allowed-test-'));
  mkdirSync(folder, { recursive: true });
  for (const [name, content] of Object.entries(files))
    writeFileSync(path.join(folder, name), JSON.stringify(content));
  return folder;
};

const good = {
  path: '*.cfg.roundGuilds',
  kind: 'added' as const,
  reason: 'a reason',
  source: ['commit abc1234'],
};

describe('the declared differences of the upgrade (#653, layer 2)', () => {
  it('name each file after its entry', () => {
    expect(slugOf(good)).toBe('added-cfg-roundguilds');
    expect(
      slugOf({ path: '*.achievements.daily.reward[*]', kind: 'changed' }),
    ).toBe('changed-achievements-daily-reward-each');
  });

  it('are read from the folder, each with a reason and a source', () => {
    for (const entry of ALLOWED) {
      expect(entry.reason.trim()).not.toBe('');
      expect(entry.source.length).toBeGreaterThan(0);
    }
    const pairs = ALLOWED.map((entry) => `${entry.kind} ${entry.path}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('may be none: the folder is emptied at each release, when the tag moves', () => {
    expect(readDeclared(folderWith({}))).toEqual([]);
    expect(readDeclared(folderWith({ '.gitkeep': '' }))).toEqual([]);
  });

  it('read a good file and refuse a file with another name, another field or a missing source', () => {
    expect(
      readDeclared(folderWith({ 'added-cfg-roundguilds.json': good })),
    ).toEqual([good]);
    expect(() => readDeclared(folderWith({ 'other.json': good }))).toThrow(
      /the file of this entry/,
    );
    expect(() =>
      readDeclared(
        folderWith({
          'added-cfg-roundguilds.json': { ...good, extra: 1 },
        }),
      ),
    ).toThrow(/the fields are/);
    expect(() =>
      readDeclared(
        folderWith({
          'added-cfg-roundguilds.json': { ...good, source: [] },
        }),
      ),
    ).toThrow(/source is a list/);
    expect(() =>
      readDeclared(
        folderWith({
          'added-cfg-roundguilds.json': { ...good, kind: 'moved' },
        }),
      ),
    ).toThrow(/kind is one of/);
  });
});
