// The clicks and forms of the page (formerly in main.ts): a click on an
// element with `data-act` runs the handler of that name, a submit runs the
// handler of the form by its id. A clicked element and a submitted form stay
// locked while the promise of its handler runs (#425, #428, logic/act-lock.ts). The handlers are the ones of the features
// (features/); each name once.
import { api } from './api.ts';
import {
  assembleActs,
  assembleForms,
  startListeners,
} from './features/assemble.ts';
import type { ClientCtx } from './features/contract.ts';
import { CLIENT_FEATURES } from './features/index.gen.ts';
import { $, setField } from './dom.ts';
import { modal } from './modal.ts';
import { render } from './render.ts';
import { go } from './routing.ts';
import { signedOut } from './session.ts';
import { client } from './logic/state.svelte.ts';
import { lockPlanet, runLocked, submitLocked } from './logic/act-lock.ts';
import { act, actHere, actOwn, apply, quiet, refresh } from './sync.ts';
import { toast } from './toast.ts';
import type { ClientPart } from './part.ts';

const setInput = (sel: string, v: string | number): void => {
  const el = $<HTMLInputElement>(sel);
  if (el) setField(el, String(v));
};

/** What the features need (features/contract.ts). */
const ctx: ClientCtx = {
  act,
  actHere,
  quiet,
  actOwn,
  modal,
  go,
  render,
  api,
  toast,
  setInput,
  apply,
  refresh,
  signedOut,
};

/** Puts the features on the page and listens to the clicks and forms. */
export function startDispatch(): void {
  lockPlanet(() => client.game?.planet?.id);
  startListeners(CLIENT_FEATURES, ctx);
  const acts = assembleActs({}, CLIENT_FEATURES, ctx);
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const fn = el ? acts[el.dataset.act!] : undefined;
    if (!el || !fn) return;
    const modified = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
    if (el instanceof HTMLAnchorElement && (modified || e.button !== 0)) return;
    e.preventDefault();
    // A rejection stays unhandled as before, so the error log sees it.
    void runLocked(el, () => fn({ ...el.dataset }));
  });
  const forms = assembleForms({}, CLIENT_FEATURES, ctx);
  // A rejection stays unhandled as before, so the error log sees it.
  document.addEventListener('submit', (e) => void submitLocked(e, forms));
}

/** The handlers of the buttons and forms (#614). */
export const clientPart: ClientPart = {
  order: 50,
  name: 'dispatch',
  start: startDispatch,
};
