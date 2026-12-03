<script lang="ts">
  // The messages of a guild chat, oldest first, in a log that keeps its place
  // (#169; `keepChatScroll` of dom.ts reads `.chat-log`): the page of a guild
  // and the admin's dialog show it. „Löschen“ is a button with data-act
  // (features/social.ts).
  // A log that lives outside a render (the chat window, the tab „Gilde“ of
  // „Nachrichten“, #496) stays at its newest line while the player has not
  // scrolled up: when it comes into sight (its size changes from nothing) and
  // when new lines come (logic/chat-scroll.ts).
  import { atEnd } from '../logic/chat-scroll.ts';
  import type { ChatLogModel } from '../logic/guilds.ts';

  let { log }: { log: ChatLogModel } = $props();
  let box = $state<HTMLElement>();
  let stuck = true;

  const toEnd = (): void => {
    if (box && stuck) box.scrollTop = box.scrollHeight;
  };

  $effect(() => {
    // A test page without layout has no ResizeObserver.
    if (!box || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(toEnd);
    watch.observe(box);
    return () => watch.disconnect();
  });

  // New lines: to the end, unless the player scrolled up.
  $effect(() => {
    void log.lines.length;
    toEnd();
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="chat-log"
  role="log"
  aria-label="Chat"
  tabindex="0"
  bind:this={box}
  onscroll={() => {
    // A log out of sight has no lengths: it keeps what it was.
    if (box?.clientHeight) stuck = atEnd(box);
  }}
>
  {#if log.lines.length}
    <ol>
      {#each log.lines as line (line.id)}
        <li>
          {#if line.event}
            <span class="dim">{line.time}</span><br /><span
              class="chat-text chat-event"
            >
              {line.text}
            </span>
          {:else}
            {#if line.name === null}<i>ehemaliges Mitglied</i>{:else}<b>
                {line.name}
              </b>{/if}
            <span class="dim">{line.time}</span><br /><span class="chat-text">
              {line.text}
            </span>
          {/if}{#if line.deletable}{' '}
            <button
              class="small red"
              data-act="guildChatDelete"
              data-id={line.id}
            >
              Löschen
            </button>
          {/if}
        </li>
      {/each}
    </ol>
  {:else}
    <p>Noch keine Nachrichten.</p>
  {/if}
</div>
