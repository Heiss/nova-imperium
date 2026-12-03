// The page of the Lexicanum that did not load (#718; owner, 2026-12-03): the
// view leaves „Lade …“ and says so, with a button that loads the page again
// through the path that keeps the forms and drafts (network.ts
// `reloadKeeping`), not an import again in place: the browser keeps a failed
// script for the whole document, so a retry in place would never recover.
import { LOAD_AGAIN, LOAD_FAILED } from './lexicanum-texts.ts';

/** Shows the failure in `target`; the button runs `reload`. */
export function showLoadFailed(target: HTMLElement, reload: () => void): void {
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.setAttribute('role', 'alert');
  const text = document.createElement('p');
  text.textContent = LOAD_FAILED;
  const again = document.createElement('button');
  again.type = 'button';
  again.textContent = LOAD_AGAIN;
  again.addEventListener('click', reload);
  notice.append(text, again);
  target.replaceChildren(notice);
}
