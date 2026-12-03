<script lang="ts">
  // The tab „Mehrfachkonten“ (#540): the proxy warning while it stands (it
  // only warns; the watch goes on), the cases of sharing and multiple accounts with
  // their accounts, times and contacts, and the shared connections both
  // players agreed to. „Erledigt“ closes a case, „Bestätigen“ confirms a pair;
  // a suspension is lifted in the tab „Spieler“.
  import {
    caseClosedAt,
    caseSummary,
    CASES_HEADING,
    CLOSE_CASE_LABEL,
    CONFIRM_LABEL,
    confirmedAt,
    CONNECTIONS_HEADING,
    contactLine,
    NO_CASES,
    NO_CONNECTIONS,
    pairLine,
    warningAdvice,
    WATCH_INTRO,
  } from '../../core/account-watch-texts.ts';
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

<p class="dim">{WATCH_INTRO}</p>
{#if watch?.warning}
  <p class="red" id="account_watch_warning">
    {watch.warning.text}
    {warningAdvice(dt(watch.warning.moment))}
  </p>
{/if}
<h3>{CASES_HEADING}</h3>
{#if watch?.cases.length}
  <ul id="account_cases">
    {#each watch.cases as found (found.id)}
      <li data-case={found.id} class:dim={found.closed !== null}>
        <b>{KINDS[found.kind]}</b>:
        {caseSummary(
          found.members.map((member) => member.name).join(', '),
          dt(found.first),
          dt(found.last),
          found.times,
        )}
        {#if found.contacts.length}
          · {found.contacts
            .map((contact) =>
              contactLine(
                contactName(contact.kind),
                contact.sender,
                dt(contact.moment),
              ),
            )
            .join('; ')}
        {/if}
        {#if found.closed === null}
          <button data-act="closeAccountCase" data-id={String(found.id)}>
            {CLOSE_CASE_LABEL}
          </button>
        {:else}
          {caseClosedAt(dt(found.closed))}
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p>{NO_CASES}</p>
{/if}
<h3>{CONNECTIONS_HEADING}</h3>
{#if watch?.connections.length}
  <ul id="shared_connection_pairs">
    {#each watch.connections as pair (`${pair.first.id} ${pair.other.id}`)}
      <li>
        {pairLine(pair.first.name, pair.other.name, dt(pair.agreed))}
        {#if pair.confirmed === null}
          <button
            data-act="confirmSharedConnection"
            data-first={pair.first.id}
            data-other={pair.other.id}
          >
            {CONFIRM_LABEL}
          </button>
        {:else}
          {confirmedAt(dt(pair.confirmed))}
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p>{NO_CONNECTIONS}</p>
{/if}
