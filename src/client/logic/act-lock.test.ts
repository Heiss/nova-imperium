// The lock of a clicked `data-act` element while its handler runs (#425), and
// of a submitted form (#428, 284a).
import { describe, expect, it, vi } from 'vitest';
import {
  lockedSubmit,
  lockKeyOf,
  lockPlanet,
  runLocked,
  submitLocked,
} from './act-lock.ts';

/** A promise and the functions that settle it. */
function pending(): {
  promise: Promise<boolean>;
  resolve: (v: boolean) => void;
  reject: (e: Error) => void;
} {
  let resolve!: (v: boolean) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets the `finally` of the lock run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('runLocked', () => {
  it('runs nothing on a second click while the handler is pending', async () => {
    const el = {};
    const p = pending();
    const run = vi.fn(() => p.promise);
    const first = runLocked(el, run);
    expect(runLocked(el, run)).toBeUndefined();
    expect(runLocked(el, run)).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
    p.resolve(true);
    await expect(first).resolves.toBe(true);
    void runLocked(el, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('frees the element after a rejected handler and passes the rejection on', async () => {
    const el = {};
    const p = pending();
    const run = vi.fn(() => p.promise);
    const first = runLocked(el, run);
    p.reject(new Error('Netzwerk'));
    expect(runLocked(el, run)).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
    await expect(first).rejects.toThrow('Netzwerk');
    const second = runLocked(el, () => Promise.resolve(true));
    await expect(second).resolves.toBe(true);
  });

  it('frees the element after a refused action (false)', async () => {
    const el = {};
    const run = vi.fn(() => Promise.resolve(false));
    void runLocked(el, run);
    await settle();
    void runLocked(el, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('locks nothing for a handler that finishes at once', () => {
    const el = {};
    const run = vi.fn(() => undefined);
    for (let i = 0; i < 3; i++) expect(runLocked(el, run)).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not block another element, nor a node that replaced the locked one', async () => {
    const locked = {};
    const p = pending();
    void runLocked(locked, () => p.promise);
    const other = vi.fn(() => pending().promise);
    void runLocked({}, other);
    void runLocked({}, other);
    expect(other).toHaveBeenCalledTimes(2);
    p.resolve(true);
    await settle();
  });

  it('stays free when the handler throws at once', () => {
    const el = {};
    const run = vi.fn(() => {
      throw new Error('kaputt');
    });
    expect(() => runLocked(el, run)).toThrow('kaputt');
    expect(() => runLocked(el, run)).toThrow('kaputt');
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('submitLocked (#428, 284a)', () => {
  /** A submit of a form with this id. */
  const submit = (form: { id: string } | null) => ({
    target: form as EventTarget | null,
    preventDefault: vi.fn(),
  });

  it('sends a form once while its handler runs, two quick Enter or a double click', async () => {
    const form = { id: 'guildchatform' };
    const p = pending();
    const send = vi.fn(() => p.promise);
    const first = submit(form);
    const second = submit(form);
    const done = submitLocked(first, { guildchatform: send });
    expect(submitLocked(second, { guildchatform: send })).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
    // The second submit is still kept from the browser's default.
    expect(first.preventDefault).toHaveBeenCalledTimes(1);
    expect(second.preventDefault).toHaveBeenCalledTimes(1);
    p.resolve(true);
    await expect(done).resolves.toBe(true);
    void submitLocked(submit(form), { guildchatform: send });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('is free again after a refusal or a network error', async () => {
    const form = { id: 'f' };
    const p = pending();
    const send = vi.fn(() => p.promise);
    const done = submitLocked(submit(form), { f: send });
    p.reject(new Error('Netzwerkfehler'));
    await expect(done).rejects.toThrow('Netzwerkfehler');
    await settle();
    const again = vi.fn(() => undefined);
    void submitLocked(submit(form), { f: again });
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('locks each form on its own', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const p = pending();
    const forms = { a: vi.fn(() => p.promise), b: vi.fn(() => p.promise) };
    void submitLocked(submit(a), forms);
    void submitLocked(submit(b), forms);
    expect(forms.a).toHaveBeenCalledTimes(1);
    expect(forms.b).toHaveBeenCalledTimes(1);
  });

  it('locks nothing for a handler without a promise', () => {
    const form = { id: 'f' };
    const run = vi.fn(() => undefined);
    expect(submitLocked(submit(form), { f: run })).toBeUndefined();
    void submitLocked(submit(form), { f: run });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps the default of a form without a handler, an own property only', () => {
    const plain = submit({ id: 'other' });
    expect(submitLocked(plain, { f: vi.fn() })).toBeUndefined();
    expect(plain.preventDefault).not.toHaveBeenCalled();
    const inherited = submit({ id: 'toString' });
    expect(submitLocked(inherited, {})).toBeUndefined();
    expect(inherited.preventDefault).not.toHaveBeenCalled();
    const none = submit(null);
    expect(submitLocked(none, { '': vi.fn() })).toBeUndefined();
    expect(none.preventDefault).not.toHaveBeenCalled();
    // A form without an id, as the browser gives it: „“.
    const nameless = submit({ id: '' });
    const empty = vi.fn();
    expect(submitLocked(nameless, { '': empty })).toBeUndefined();
    expect(empty).not.toHaveBeenCalled();
    expect(nameless.preventDefault).not.toHaveBeenCalled();
  });
});

describe('lockedSubmit, the onsubmit of a form of a view (#428)', () => {
  const event = (form: object | null) => ({
    currentTarget: form as EventTarget | null,
    preventDefault: vi.fn(),
  });

  it('stops the default every time and runs the handler once while it is pending', async () => {
    const form = { id: 'pm-block' };
    const p = pending();
    const handle = vi.fn(() => p.promise);
    const submit = lockedSubmit(handle);
    const first = event(form);
    const second = event(form);
    submit(first);
    submit(second);
    expect(handle).toHaveBeenCalledTimes(1);
    expect(handle).toHaveBeenCalledWith(first);
    expect(first.preventDefault).toHaveBeenCalledTimes(1);
    expect(second.preventDefault).toHaveBeenCalledTimes(1);
    p.resolve(true);
    await settle();
    submit(event(form));
    expect(handle).toHaveBeenCalledTimes(2);
  });

  it('runs nothing without a form, but still stops the default', () => {
    const handle = vi.fn();
    const none = event(null);
    lockedSubmit(handle)(none);
    expect(handle).not.toHaveBeenCalled();
    expect(none.preventDefault).toHaveBeenCalledTimes(1);
  });
});

describe('the lock belongs to the action, not to the element (#482, D3)', () => {
  /** A button as the page has it: its `data-act` and the other `data-*`. */
  const button = (action: string, more: Record<string, string> = {}) => ({
    dataset: Object.fromEntries([['act', action], ...Object.entries(more)]),
  });

  it('locks a button rendered again for the same action while the call is on its way', async () => {
    const waiting = pending();
    const handler = vi.fn(() => waiting.promise);
    void runLocked(button('build', { target: 'metal' }), handler);
    // The render made a new element with the same data-*.
    expect(
      runLocked(button('build', { target: 'metal' }), handler),
    ).toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(1);
    waiting.resolve(true);
    await settle();
    void runLocked(button('build', { target: 'metal' }), handler);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('does not lock another target or another action', () => {
    const waiting = pending();
    const handler = vi.fn(() => waiting.promise);
    void runLocked(button('build', { target: 'metal' }), handler);
    void runLocked(button('build', { target: 'crystal' }), handler);
    void runLocked(button('cancelBuild'), handler);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('is one lock per planet: another planet shown is another action', () => {
    let planet: string | undefined = 'planet-one';
    lockPlanet(() => planet);
    const waiting = pending();
    const handler = vi.fn(() => waiting.promise);
    void runLocked(button('build', { target: 'metal' }), handler);
    planet = 'planet-two';
    void runLocked(button('build', { target: 'metal' }), handler);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(lockKeyOf(button('build', { target: 'metal' }))).toContain(
      'planet-two',
    );
    lockPlanet(() => undefined);
  });

  it('locks a form by its id, also a form that a render made new', () => {
    const waiting = pending();
    const handler = vi.fn(() => waiting.promise);
    void runLocked({ id: 'guildchatform' }, handler);
    expect(runLocked({ id: 'guildchatform' }, handler)).toBeUndefined();
    void runLocked({ id: 'otherform' }, handler);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('tells two elements without data-act or id apart', () => {
    expect(lockKeyOf({})).not.toBe(lockKeyOf({}));
    const same = {};
    expect(lockKeyOf(same)).toBe(lockKeyOf(same));
  });
});
