// The lock of a clicked `data-act` element (#425, owner, 2026-11-26, 186a), and
// of a submitted form (#428, owner, 2026-11-27, 284a): while
// the promise of its handler runs, a further click runs nothing; the lock ends
// in `finally`, whatever the outcome, which is the end of the whole call with
// its repetitions (#482, D3). A handler that returns no promise (a fold, a
// dialog) locks nothing. The lock belongs to the action, not to the element
// (#482, D3; owner, 2026-12-03): the key is the `data-act` with the other
// `data-*` of the button, or the id of the form, and the planet shown, so a
// button that a render makes new while the call is on its way is locked too.
// It touches no attribute: a `disabled` of the view is never changed.
const running = new Set<string>();

/** The planet shown, for the key of a lock: given by the page (dispatch.ts), none in a test. */
let planetShown: () => string | undefined = () => undefined;

/** Tells the lock where to read the planet shown. */
export function lockPlanet(read: () => string | undefined): void {
  planetShown = read;
}

// Elements that carry nothing to tell them from another: told apart by identity.
const anonymous = new WeakMap<object, string>();
let anonymousCount = 0;

/** The `data-*` of a button as text pairs, sorted; none for anything without a dataset. */
function dataOf(element: object): string[] {
  const dataset = 'dataset' in element ? element.dataset : null;
  if (typeof dataset !== 'object' || dataset === null) return [];
  return Object.entries(dataset)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([name, value]) => `${name}=${value}`)
    .sort();
}

/**
 * The key of the action an element starts (#482, D3; owner, 2026-12-03): the
 * `data-act` and every other `data-*` of a button, sorted, or the id of a
 * form, and the planet shown, so a button rendered again for the same action
 * is the same lock as the one it replaced. An element with neither is its own.
 */
export function lockKeyOf(element: object): string {
  const planet = planetShown() ?? '';
  const data = dataOf(element);
  if (data.some((pair) => pair.startsWith('act=')))
    return `act|${data.join('&')}|${planet}`;
  if ('id' in element && typeof element.id === 'string' && element.id)
    return `form|${element.id}|${planet}`;
  const known = anonymous.get(element) ?? `element|${++anonymousCount}`;
  anonymous.set(element, known);
  return known;
}

/** Frees every lock: for the tests, whose handlers may never settle. */
export function resetLocks(): void {
  running.clear();
}

/**
 * Runs `run` for `el` unless a promise of an earlier run for the same action
 * is pending: the one of this element or of a button of the same key. Gives
 * the promise of the run with the lock's `finally`, which settles as the run
 * did, or undefined when nothing ran or nothing is pending.
 */
export function runLocked(
  el: object,
  run: () => unknown,
): Promise<unknown> | undefined {
  const lock = lockKeyOf(el);
  if (running.has(lock)) return undefined;
  const result = run();
  if (!(result instanceof Promise)) return undefined;
  running.add(lock);
  return result.finally(() => running.delete(lock));
}

/** Something that is submitted: its target (the form) and the default to prevent. */
interface Submit {
  target: EventTarget | null;
  preventDefault(): void;
}

/**
 * The submit of a form, by its id (#428, 284a): every form, the chats
 * included, stays locked while the promise of its handler runs, so two quick
 * Enter or a double click send once; it is free again when the action
 * ended, also after a refusal or a network error. A form without a handler
 * keeps its default.
 */
export function submitLocked(
  e: Submit,
  forms: Readonly<Record<string, () => unknown>>,
): Promise<unknown> | undefined {
  const form = e.target as { id?: string } | null;
  const id = form?.id;
  const handle = id && Object.hasOwn(forms, id) ? forms[id] : undefined;
  if (!form || !handle) return undefined;
  e.preventDefault();
  return runLocked(form, handle);
}

/** A submit of a form of a view: its form and the default to prevent. */
interface ViewSubmit {
  currentTarget: EventTarget | null;
  preventDefault(): void;
}

/**
 * The `onsubmit` of a form of a view (#428, 284a): the browser's default
 * is always stopped, and `handle` runs through `runLocked`, keyed by the
 * form, so a second submit while the promise of the first runs does
 * nothing. `handle` returns the promise of its action, or nothing locks.
 */
export const lockedSubmit =
  <E extends ViewSubmit>(handle: (e: E) => unknown) =>
  (e: E): void => {
    e.preventDefault();
    const form = e.currentTarget;
    if (form) void runLocked(form, () => handle(e));
  };
