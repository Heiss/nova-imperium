<script lang="ts">
  // The tab „Mehrfachkonten“ (#540): the proxy warning while it stands (it
  // only warns; the watch goes on), the cases of sharing and multiple accounts with
  // their accounts, times and contacts, and the shared connections both
  // players agreed to. „Erledigt“ closes a case, „Bestätigen“ confirms a pair;
  // a suspension is lifted in the tab „Spieler“.
  import type { AccountWatchView } from '../../core/state/shared-connections.ts';
  import { missionText } from '../../core/text.ts';
  import { dt } from '../logic/format.ts';

  let { watch }: { watch: AccountWatchView | null } = $props();

  // The German texts of this tab (the kind names below, the intro paragraph,
  // the warning, the headings and the empty lists) are proposed, not owner
  // wording [V] (review of #574).
  const KINDS = { sharing: 'Geteiltes Konto', multiple: 'Mehrfachkonten' };
  // The name of a contact is the game's name of its mission (#540).
  const contactName = (kind: string): string => missionText(kind)?.n ?? kind;
</script>

<p class="dim">
  Die Erkennung schaltest du im Bereich „Automatisierung“. Gesperrt wird nie
  automatisch: Jeder Fall ist ein Hinweis für dich. Adressen und Geräte
  speichert der Server nur als gesalzene Prüfsummen, 30 Tage lang.
</p>
{#if watch?.warning}
  <p class="red" id="account_watch_warning">
    {watch.warning.text} Die Erkennung läuft weiter: Prüfe die Einrichtung des Proxys,
    bevor du einen Fall entscheidest (zuletzt {dt(watch.warning.at)}).
  </p>
{/if}
<h3>Verdachtsfälle</h3>
{#if watch?.cases.length}
  <ul id="account_cases">
    {#each watch.cases as found (found.id)}
      <li data-case={found.id} class:dim={found.closed !== null}>
        <b>{KINDS[found.kind]}</b>:
        {found.members.map((member) => member.name).join(', ')} · erstmals
        {dt(found.first)}, zuletzt {dt(found.last)}, {found.times}-mal
        {#if found.contacts.length}
          · {found.contacts
            .map(
              (contact) =>
                `${contactName(contact.kind)} von ${contact.sender} am ${dt(contact.at)}`,
            )
            .join('; ')}
        {/if}
        {#if found.closed === null}
          <button data-act="closeAccountCase" data-id={String(found.id)}
            >Erledigt</button
          >
        {:else}
          · erledigt {dt(found.closed)}
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p>Keine Verdachtsfälle.</p>
{/if}
<h3>Gemeinsame Internetanschlüsse</h3>
{#if watch?.connections.length}
  <ul id="shared_connection_pairs">
    {#each watch.connections as pair (`${pair.one.id} ${pair.other.id}`)}
      <li>
        {pair.one.name} und {pair.other.name}, gemeldet {dt(pair.agreed)}
        {#if pair.confirmed === null}
          <button
            data-act="confirmSharedConnection"
            data-one={pair.one.id}
            data-other={pair.other.id}>Bestätigen</button
          >
        {:else}
          · bestätigt {dt(pair.confirmed)}
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p>Keine gemeldeten Anschlüsse.</p>
{/if}
