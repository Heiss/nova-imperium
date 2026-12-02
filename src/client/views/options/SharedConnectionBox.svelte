<script lang="ts">
  // „Optionen“, the box „Gemeinsamer Internetanschluss“ (#540,
  // views/options/shared-connections.ts): a player names another with whom
  // he shares a connection; the other agrees, the admin confirms. The texts of
  // the box, the intro paragraph first, are proposed, not owner wording [V]
  // (review of #574).
  import Box from '../Box.svelte';
  import type { BoxProps } from './contract.ts';
  import type { SharedConnectionPart } from '../../logic/options/shared-connections.ts';

  let { page, section }: BoxProps<SharedConnectionPart> = $props();
</script>

<Box title="Gemeinsamer Internetanschluss" {section}>
  <p>
    Teilst du einen Internetanschluss mit anderen Spielern, melde das hier. Der
    andere Spieler bestätigt es, danach prüft die Spielleitung.
  </p>
  {#if page.connections.length}
    <ul id="shared_connections">
      {#each page.connections as row (row.uid)}
        <li data-shared={row.uid}>
          {row.name}: {row.status}
          {#if row.asked}
            <button
              data-act="answerSharedConnection"
              data-uid={row.uid}
              data-accept="1">Bestätigen</button
            >
            <button
              data-act="answerSharedConnection"
              data-uid={row.uid}
              data-accept="0">Ablehnen</button
            >
          {:else}
            <button data-act="endSharedConnection" data-uid={row.uid}
              >Beenden</button
            >
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p>
    <label for="shared_name">Spielername</label>
    <input id="shared_name" maxlength="20" autocomplete="off" />
    <button data-act="askSharedConnection">Melden</button>
  </p>
</Box>
