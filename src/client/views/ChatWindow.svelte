<script lang="ts">
  // The chat window at the bottom right (#496, owner, 2026-11-28), from
  // chatWindowPage() of logic/chat-window.ts: closed, a button „Chat“ with the
  // unread entries; open, the tabs „Gilde“ (GuildChat.svelte at the place
  // `window`) and „Persönlich“ (PmInbox.svelte as on the lock screen: the
  // conversations and the open one with „Antworten“). Mounted once
  // (views/chat-window.ts), so the open conversation and what is typed stay
  // over the poll. Open or closed and the tab are kept per player in this
  // browser. On a phone nothing at all (3): no window, no button.
  import { onMount, tick } from 'svelte';
  import type { Readable } from 'svelte/store';
  import { showGuildChat } from '../logic/chat-shown.ts';
  import {
    CHAT_WINDOW_LABELS,
    readPrefs,
    shownTab,
    writePrefs,
    type ChatWindowPage,
    type ChatWindowTab,
  } from '../logic/chat-window.ts';
  import GuildChat from './GuildChat.svelte';
  import PmInbox from './PmInbox.svelte';

  let {
    viewState,
  }: { viewState: Readable<{ page: ChatWindowPage; uid: string }> } = $props();

  const PHONE = '(max-width: 760px)';
  const store = (): Storage => window.localStorage;

  // The window is mounted anew for another player (views/chat-window.ts).
  // svelte-ignore state_referenced_locally
  let prefs = $state(readPrefs($viewState.uid, store));
  let phone = $state(window.matchMedia(PHONE).matches);
  const page = $derived($viewState.page);
  const tab = $derived(shownTab(page, prefs.tab));

  onMount(() => {
    const media = window.matchMedia(PHONE);
    const follow = (): void => void (phone = media.matches);
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  });

  // The chat in sight is a visit of it (#496).
  $effect(() => {
    showGuildChat('window', !phone && prefs.open && tab === 'guild');
    return () => showGuildChat('window', false);
  });

  function keep(next: Partial<typeof prefs>): void {
    prefs = { ...prefs, ...next };
    writePrefs($viewState.uid, prefs, store);
  }

  let opener = $state<HTMLButtonElement>();

  /** Opens or closes the window; the focus goes to the shown tab, or stays on „Chat“ (PR #500). */
  async function toggle(open: boolean): Promise<void> {
    keep({ open });
    await tick();
    if (open) document.getElementById(`chatwin-tab-${tab}`)?.focus();
    else opener?.focus();
  }

  /** The arrow keys, Home and End move between the tabs (the pattern of a tab list). */
  function move(event: KeyboardEvent): void {
    const keys = page.tabs.map((t) => t.key);
    const at = keys.indexOf(tab);
    const moves: Record<string, number> = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: keys.length - 1,
    };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    const next: ChatWindowTab =
      keys[(moves[event.key]! + keys.length) % keys.length]!;
    keep({ tab: next });
    document.getElementById(`chatwin-tab-${next}`)?.focus();
  }
</script>

{#if !phone}
  <!-- One button opens and closes the window, so the focus stays on it when
  it closes (PR #500); the body is in the page only while open, so no hidden
  field or heading doubles one of the view. The title is no h2 of the page
  for the same reason [V]. -->
  <section
    class={prefs.open ? 'chatwin' : 'chatwin-closed'}
    aria-labelledby={prefs.open ? 'chatwin-title' : undefined}
    aria-label={prefs.open ? undefined : CHAT_WINDOW_LABELS.title}
  >
    <div class="chatwin-hd">
      {#if prefs.open}<p
          id="chatwin-title"
          class="chatwin-title"
          role="heading"
          aria-level="2"
        >
          {CHAT_WINDOW_LABELS.title}
        </p>{/if}
      <button
        type="button"
        class={prefs.open ? 'small' : 'chatwin-open'}
        aria-controls="chatwin-body"
        aria-expanded={prefs.open}
        bind:this={opener}
        onclick={() => void toggle(!prefs.open)}
      >
        {prefs.open ? CHAT_WINDOW_LABELS.close : page.button}
      </button>
    </div>
    {#if prefs.open}<div id="chatwin-body" class="chatwin-body">
        <div
          role="tablist"
          aria-label={CHAT_WINDOW_LABELS.title}
          class="flex pm-tabs"
        >
          {#each page.tabs as t (t.key)}
            <button
              id="chatwin-tab-{t.key}"
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              aria-controls="chatwin-panel-{t.key}"
              tabindex={tab === t.key ? 0 : -1}
              onclick={() => keep({ tab: t.key })}
              onkeydown={move}
            >
              {t.label}
            </button>
          {/each}
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
        {#if page.guild}<section
            id="chatwin-panel-guild"
            class="chatwin-bd"
            role="tabpanel"
            aria-labelledby="chatwin-tab-guild"
            hidden={tab !== 'guild'}
          >
            <GuildChat chat={page.guild} place="window" />
          </section>{/if}
        <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
        <section
          id="chatwin-panel-private"
          class="chatwin-bd"
          role="tabpanel"
          aria-labelledby="chatwin-tab-private"
          hidden={tab !== 'private'}
        >
          <PmInbox page={page.mail} lock />
        </section>
      </div>{/if}
  </section>
{/if}
