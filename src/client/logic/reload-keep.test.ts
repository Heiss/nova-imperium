// What a page keeps over the reload of a new build (#560): the forms and
// the drafts, taken once by the next load; a broken or missing storage keeps
// nothing and fails nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEPT_KEY, keep, take, type TabStore } from './reload-keep.ts';

/** A storage of a tab in memory. */
const memory = (): TabStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('what a page keeps over the reload of a new build (#560)', () => {
  it('keeps the forms and drafts for the next load, which takes them once', () => {
    const store = memory();
    const kept = {
      forms: { fleet: { mission: 'attack', ships: { lf: '3' } } },
      drafts: { guildChat: 'Hallo' },
    };
    keep(store, kept);
    expect(JSON.parse(store.data.get(KEPT_KEY)!)).toEqual(kept);
    expect(take(store)).toEqual(kept);
    expect(take(store)).toBeNull();
  });

  it('keeps and takes nothing without a storage, or from a broken one', () => {
    keep(null, { forms: {}, drafts: {} });
    expect(take(null)).toBeNull();
    const full: TabStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(() => keep(full, { forms: {}, drafts: {} })).not.toThrow();
    expect(take(full)).toBeNull();
  });

  it('takes only forms that are objects and drafts that are texts', () => {
    const store = memory();
    for (const text of [
      'kaputt',
      '[]',
      '{"forms":[],"drafts":{}}',
      '{"forms":{}}',
    ]) {
      store.data.set(KEPT_KEY, text);
      expect(take(store)).toBeNull();
    }
    store.data.set(
      KEPT_KEY,
      JSON.stringify({
        forms: { a: { x: 1 }, b: 'no', c: null },
        drafts: { guildChat: 'ok', windowChat: 5 },
      }),
    );
    expect(take(store)).toEqual({
      forms: { a: { x: 1 } },
      drafts: { guildChat: 'ok' },
    });
  });

  it('puts the kept forms and drafts back as their modules start, once', async () => {
    const store = memory();
    keep(store, {
      forms: { guild: { tag: 'ABC', name: 'Die Abc' } },
      drafts: {
        friendName: 'Bert',
        guildChat: 'Hallo Gilde',
        windowChat: 'Hallo Fenster',
        nope: 'x',
      },
    });
    vi.stubGlobal('sessionStorage', store);
    const { guildForm } = await import('./guild-form.svelte.ts');
    const { drafts } = await import('./drafts.svelte.ts');
    const { snapshotForms } = await import('./form-state.svelte.ts');
    expect(guildForm.tag).toBe('ABC');
    expect(guildForm.name).toBe('Die Abc');
    expect(drafts.get('friendName')).toBe('Bert');
    expect(drafts.snapshot()).toEqual({
      friendName: 'Bert',
      guildChat: 'Hallo Gilde',
      windowChat: 'Hallo Fenster',
    });
    expect(store.data.has(KEPT_KEY)).toBe(false);
    expect(snapshotForms().guild).toMatchObject({ tag: 'ABC' });
  });
});
