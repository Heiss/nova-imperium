<script lang="ts">
  // „Optionen“, the box „Gemeinsamer Internetanschluss“ (#540,
  // views/options/shared-connections.ts): a player names another with whom
  // he shares a connection; the other agrees, the admin confirms. The texts of
  // the box, the intro paragraph first, are proposed, not owner wording [V]
  // (review of #574).
  import {
    ASK_LABEL,
    CONFIRM_LABEL,
    CONNECTION_INTRO,
    END_LABEL,
    NAME_LABEL,
    REFUSE_LABEL,
  } from '../../../core/account-watch-texts.ts';
  import Box from '../Box.svelte';
  import type { BoxProps } from './contract.ts';
  import type { SharedConnectionPart } from '../../logic/options/shared-connections.ts';

  let { page, section }: BoxProps<SharedConnectionPart> = $props();
</script>

<Box title="Gemeinsamer Internetanschluss" {section}>
  <p>{CONNECTION_INTRO}</p>
  {#if page.connections.length}
    <ul id="shared_connections">
      {#each page.connections as row (row.userId)}
        <li data-shared={row.userId}>
          {row.name}: {row.status}
          {#if row.asked}
            <button
              data-act="answerSharedConnection"
              data-user-id={row.userId}
              data-accept="1"
            >
              {CONFIRM_LABEL}
            </button>
            <button
              data-act="answerSharedConnection"
              data-user-id={row.userId}
              data-accept="0"
            >
              {REFUSE_LABEL}
            </button>
          {:else}
            <button data-act="endSharedConnection" data-user-id={row.userId}>
              {END_LABEL}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p>
    <label for="shared_name">{NAME_LABEL}</label>
    <input id="shared_name" maxlength="20" autocomplete="off" />
    <button data-act="askSharedConnection">{ASK_LABEL}</button>
  </p>
</Box>
