// The names of the scripts of a build (#482 D1; owner, 2026-12-03): the build
// id is the suffix, so the same name is the same bytes. The sizes are kept by
// name without the id (scripts/budgets.ts).
import { describe, expect, it } from 'vitest';
import { chunkName } from '../../scripts/budgets.ts';
import { withBuildId } from '../../vite.config.ts';

const BUILD_ID = 'nova-build-0123456789abcdef';

describe('the name of a script with the build id', () => {
  it('replaces the hash of a chunk and puts the id after the name of the entry', () => {
    expect(withBuildId('app.js', BUILD_ID)).toBe('app.0123456789abcdef.js');
    expect(withBuildId('assets/LevelTable-CrZoR0Q7.js', BUILD_ID)).toBe(
      'assets/LevelTable.0123456789abcdef.js',
    );
    expect(withBuildId('assets/Lexi-con_Panel-BtA8iMWY.js', BUILD_ID)).toBe(
      'assets/Lexi-con_Panel.0123456789abcdef.js',
    );
  });

  it('is the name the budgets keep: the same for every build', () => {
    for (const file of ['app.js', 'assets/LevelTable-CrZoR0Q7.js'])
      expect(chunkName(withBuildId(file, BUILD_ID))).toBe(chunkName(file));
    expect(chunkName('app.0123456789abcdef.js')).toBe('app.js');
    expect(chunkName('assets/LevelTable.0123456789abcdef.js')).toBe(
      'assets/LevelTable.js',
    );
    expect(chunkName('style.css')).toBe('style.css');
    expect(chunkName('push-worker.js')).toBe('push-worker.js');
  });
});
