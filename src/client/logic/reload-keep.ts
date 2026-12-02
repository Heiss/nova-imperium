// What a page keeps over the reload of a new build (#560; owner,
// 2026-12-01): the server refuses a call of an older build (409), the page
// loads again and shows the forms and drafts the player had typed. They
// wait in the storage of the tab for that one load; the refused action is
// not sent again.

/** The forms by their name and the drafts by their field. */
export interface Kept {
  forms: Record<string, Record<string, unknown>>;
  drafts: Record<string, string>;
}

/** The part of the storage of the tab it needs. */
export interface TabStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The key in the storage of the tab. */
export const KEPT_KEY = 'nova-reload-kept';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Keeps the forms and drafts for the next load; without a storage nothing. */
export function keep(store: TabStore | null, kept: Kept): void {
  try {
    store?.setItem(KEPT_KEY, JSON.stringify(kept));
  } catch {
    // A full or blocked storage: the reload goes on without them.
  }
}

/** What the last page kept, once: it is taken out of the storage. */
export function take(store: TabStore | null): Kept | null {
  try {
    if (!store) return null;
    const text = store.getItem(KEPT_KEY);
    if (!text) return null;
    store.removeItem(KEPT_KEY);
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || !isRecord(data.forms) || !isRecord(data.drafts))
      return null;
    const forms = Object.fromEntries(
      Object.entries(data.forms).filter(
        (e): e is [string, Record<string, unknown>] => isRecord(e[1]),
      ),
    );
    const drafts = Object.fromEntries(
      Object.entries(data.drafts).filter(
        (e): e is [string, string] => typeof e[1] === 'string',
      ),
    );
    return { forms, drafts };
  } catch {
    return null;
  }
}

/** The storage of the tab, or null where there is none (a test, a blocked one). */
export function tabStore(): TabStore | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

let kept: Kept | null | undefined;

/** What the last page kept, taken once for this load. */
export function keptOnce(): Kept | null {
  if (kept === undefined) kept = take(tabStore());
  return kept;
}
