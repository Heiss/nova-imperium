// The Lexicanum in the frame of the game (#285): the page as a view, the
// side panel that the „?“ of a list entry opens on a desktop; the actions of
// its links are in features/lexicanum.ts. Only this small part is in the
// start bundle; the page, the panel and the articles load as their own chunk
// when first opened (#242), so src/client/main.ts and the start bundle do not
// grow.
import { mount, unmount } from 'svelte';
import { loadLazy } from '../lazy.ts';
import { reloadKeeping } from '../network.ts';
import { showLoadFailed } from './lexicanum-failed.ts';
import { closePanel, markOpen, openArticle } from './lexicanum-nav.ts';
import { lex } from './lexicanum-state.svelte.ts';
import type { ClientView } from './contract.ts';
import {
  ARTICLE_PARAM,
  articleParam,
  LEXICANUM_VIEW,
} from '../logic/address.ts';

/** Below this width the „?“ opens the page instead of the side panel. */
const PHONE = '(max-width: 760px)';

const LOADING = '<div class="notice">Lade …</div>';

let panel: Promise<unknown> | null = null;

/** Mounts the side panel once, on the first „?“ (#242). */
function loadPanel(): void {
  panel ??= loadLazy(() => import('./LexicanumPanel.svelte')).then((loaded) => {
    // A script that did not load is not kept: the next „?“ loads it again.
    if (!loaded) {
      panel = null;
      return closePanel(false);
    }
    mount(loaded.default, { target: document.body });
    // The panel closes when its list is gone (another view).
    new MutationObserver(() => {
      if (lex.opener && !document.getElementById(`exq_${lex.opener}`))
        closePanel(false);
    }).observe(document.getElementById('view')!, {
      childList: true,
      subtree: true,
    });
  });
}

/**
 * The „?“ of a list entry: on a desktop it opens or closes the article in
 * the side panel, on a phone it opens the page (#285).
 */
export function openEntry(key: string): void {
  if (matchMedia(PHONE).matches) return openArticle(key);
  if (lex.opener === key) return closePanel();
  lex.opener = key;
  lex.panel = key;
  markOpen(key);
  loadPanel();
}

/** The page of the Lexicanum as a view; it follows the address. */
function mountLexicanum(target: HTMLElement) {
  lex.article = articleParam(location.search);
  target.innerHTML = LOADING;
  let component: ReturnType<typeof mount> | null = null;
  let gone = false;
  void loadLazy(
    () => import('./LexicanumPage.svelte'),
    () => {
      if (!gone) showLoadFailed(target, reloadKeeping);
    },
  ).then((loaded) => {
    if (gone || !loaded) return;
    target.replaceChildren();
    component = mount(loaded.default, { target });
  });
  return {
    update: () => {
      lex.article = articleParam(location.search);
    },
    destroy: () => {
      gone = true;
      if (component) void unmount(component);
    },
  };
}

export const clientViews = [
  {
    key: LEXICANUM_VIEW,
    // The article the page shows (#285).
    address: [ARTICLE_PARAM],
    mount: mountLexicanum,
    menu: { order: 160, label: 'Lexicanum' },
  },
] satisfies readonly ClientView[];
