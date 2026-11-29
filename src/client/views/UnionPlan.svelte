<script lang="ts">
  import { text } from '../../core/text.ts';
  import { earliestUnionArrival } from '../../core/union-planning.ts';
  import { client } from '../logic/state.svelte.ts';
  import { coords, dt, dur, fmt } from '../logic/format.ts';
  import { countdown } from '../logic/overview.ts';
  import type { FleetPage } from '../logic/fleet.ts';
  import { unionEditor } from '../logic/union-editor.svelte.ts';
  import {
    localArrival,
    unionPlanningAnchor,
  } from '../logic/union-planning.ts';
  import Due from './Due.svelte';
  import UnionContributionEditor from './UnionContributionEditor.svelte';

  type Planning = NonNullable<FleetPage['planning']>;
  let {
    page,
    plan,
  }: { page: Planning; plan: Planning['data']['plans'][number] } = $props();
  let arrival = $state<string>();
  let invite = $state('');
  const own = $derived(plan.contributions.filter((c) => c.owner === page.uid));
  const leads = $derived(plan.leader === page.uid);
  const planning = $derived(plan.arrival === undefined);
  const editing = $derived(own.find((c) => c.id === unionEditor.contribution));
  const now = $derived(client.shown?.now ?? page.now);
  const earliest = $derived(now + (plan.longest ?? 0));
  const value = $derived(
    arrival ?? (plan.desired === undefined ? '' : localArrival(plan.desired)),
  );
  const tooEarly = $derived(
    value !== '' && new Date(value).getTime() < earliest,
  );
</script>

<section class="box" id={unionPlanningAnchor(plan.id)} tabindex="-1">
  <div class="hd">Verbandsangriff auf {coords(plan.destination)}</div>
  <div class="bd">
    <div>
      <b>{planning ? 'Planung' : 'Ausführung'}</b> · Anführer {page.names[
        plan.leader
      ]?.name ?? '–'}
    </div>
    {#if planning}
      <div class="dim mt">Planung läuft am {dt(plan.expires)} ab.</div>
    {:else}
      <div class="mt">
        Gemeinsame Ankunft in <Due due={countdown(plan.arrival!, now)} />
      </div>
    {/if}

    <div class="mt10">
      <b>Teilnehmer</b> · {plan.contributions
        .map((c) => c.owner)
        .filter((id, index, ids) => ids.indexOf(id) === index)
        .map((id) => page.names[id]?.name ?? '–')
        .join(', ')}
      {#if planning && plan.invited.length}
        <div class="dim">
          Eingeladen: {plan.invited
            .filter((id) => !plan.contributions.some((c) => c.owner === id))
            .map((id) => page.names[id]?.name)
            .filter(Boolean)
            .join(', ') || '–'}
        </div>
      {/if}
    </div>

    {#if leads && plan.longest !== undefined}
      <div class="mt">
        Längste Flugdauer zum Ziel: <b>{dur(plan.longest)}</b>
      </div>
    {/if}
    {#if planning && page.timed}
      {#if leads && page.enabled}
        <div class="mt10">
          <label for={'union-arrival-' + plan.id}>Gewünschte Ankunft</label>
          <input
            id={'union-arrival-' + plan.id}
            type="datetime-local"
            {value}
            oninput={(event) => (arrival = event.currentTarget.value)}
          />
          <button
            class="small"
            data-act="setUnionArrival"
            data-id={plan.id}
            data-arrival={new Date(value).getTime()}
            disabled={!value || tooEarly}>Termin speichern</button
          >
        </div>
        {#if tooEarly}
          <div class="mt">
            <span class="bad"
              >Früheste gemeinsame Ankunft: {dt(
                earliestUnionArrival(now, plan.longest ?? 0),
              )}.</span
            >
            <button
              class="small"
              data-act="setUnionArrival"
              data-id={plan.id}
              data-arrival={earliestUnionArrival(now, plan.longest ?? 0)}
              onclick={() =>
                (arrival = localArrival(
                  earliestUnionArrival(now, plan.longest ?? 0),
                ))}>Anpassen</button
            >
          </div>
        {/if}
      {:else if plan.desired !== undefined}
        <div class="mt">Gewünschte Ankunft: {dt(plan.desired)}</div>
      {/if}
    {/if}

    <h3>Deine Flottenbeiträge ({own.length})</h3>
    {#if own.length}
      <ul class="contributions" aria-label="Deine Flottenbeiträge" role="list">
        {#each own as c (c.id)}
          <li>
            <div class="contribution">
              <b
                >{page.data.sources.find((source) => source.id === c.from)
                  ?.name ?? ''}
                {coords(c.origin)}</b
              >
              <div>
                {Object.entries(c.ships ?? {})
                  .map(([key, n]) => fmt(n) + ' × ' + (text(key)?.n ?? key))
                  .join(', ')}
              </div>
              <div class="dim">{fmt(c.fuel ?? 0)} Promethium</div>
              <div class="good">
                {#if planning}Reserviert
                {:else if c.dep !== undefined && c.dep > now}Start in <Due
                    due={countdown(c.dep, now)}
                  />
                {:else}Unterwegs{/if}
              </div>
            </div>
            {#if planning}
              <div class="contribution-actions">
                {#if page.enabled}
                  <button
                    class="small"
                    onclick={() => {
                      unionEditor.plan = plan.id;
                      unionEditor.contribution = c.id;
                    }}>Bearbeiten</button
                  >
                {/if}
                {#if c.id !== plan.id}
                  <button
                    class="small"
                    data-act="removeUnionContribution"
                    data-id={plan.id}
                    data-contribution={c.id}>Zurückziehen</button
                  >
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {:else if planning}
      <p class="dim">Du hast noch keine Flotte zugesagt.</p>
    {/if}

    {#if planning && page.enabled}
      {#if unionEditor.plan === plan.id}
        {#key unionEditor.contribution}
          <UnionContributionEditor {page} {plan} {editing} />
        {/key}
      {:else}
        <div class="mt10">
          <button
            onclick={() => {
              unionEditor.plan = plan.id;
              unionEditor.contribution = '';
            }}
          >
            {own.length ? '+ Weitere Flotte hinzufügen' : 'Flotte hinzufügen'}
          </button>
        </div>
      {/if}
    {/if}
    {#if leads && (planning || plan.arrival! > now)}
      {#if planning && page.enabled}
        <div class="mt10">
          <label for={'union-invite-' + plan.id}>Spieler einladen</label>
          <input
            id={'union-invite-' + plan.id}
            placeholder="Spielername"
            maxlength="20"
            list={'union-suggestions-' + plan.id}
            bind:value={invite}
          />
          <datalist id={'union-suggestions-' + plan.id}>
            {#each plan.suggestions as name (name)}<option value={name}
              ></option>{/each}
          </datalist>
          <button
            class="small"
            data-act="inviteUnionDraft"
            data-id={plan.id}
            disabled={!invite.trim()}>Einladen</button
          >
        </div>
      {/if}
      <div class="mt10">
        {#if planning && page.enabled}
          <button
            data-act="startUnionDraft"
            data-id={plan.id}
            data-arrival={page.timed ? new Date(value).getTime() : undefined}
            disabled={page.timed && (!value || tooEarly)}
            >Verband starten</button
          >
        {/if}
        <button
          class="small"
          data-act="cancelUnionDraft"
          data-id={plan.id}
          data-confirm={planning
            ? 'Verbandsplanung auflösen?'
            : 'Verbandsangriff abbrechen? Reservierte Schiffe werden freigegeben, gestartete Flotten kehren um.'}
          >{planning ? 'Verband auflösen' : 'Verband abbrechen'}</button
        >
      </div>
    {/if}
  </div>
</section>

<style>
  .contributions {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .contributions li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.6rem 0;
    border-top: 1px solid var(--line, #5c4834);
  }
  .contribution,
  .contribution-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.85rem;
    min-width: 0;
  }
  @media (max-width: 760px) {
    .contribution {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      width: 100%;
    }
    .contribution b {
      grid-column: 1 / -1;
      overflow-wrap: anywhere;
    }
    .contribution-actions button {
      min-height: 44px;
    }
  }
</style>
