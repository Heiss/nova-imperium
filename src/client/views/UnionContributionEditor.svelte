<script lang="ts">
  import { canFly } from '../../core/catalog.ts';
  import { distance, fuelFor } from '../../core/flight.ts';
  import { text } from '../../core/text.ts';
  import type { Levels } from '../../core/types.ts';
  import { UNION_PLAN_SPEED } from '../../core/union-planning.ts';
  import type { FleetPage } from '../logic/fleet.ts';
  import { coords, fmt } from '../logic/format.ts';
  import { unionEditor } from '../logic/union-editor.svelte.ts';
  import {
    UNION_FUEL_HELP,
    UNION_RESERVATION_HELP,
  } from '../logic/union-planning.ts';

  type Planning = NonNullable<FleetPage['planning']>;
  type Plan = Planning['data']['plans'][number];
  let {
    page,
    plan,
    editing,
  }: {
    page: Planning;
    plan: Plan;
    editing: Plan['contributions'][number] | undefined;
  } = $props();
  let selectedFrom = $state<string>();
  let selectedShips = $state<Levels>();
  const source = $derived(
    page.data.sources.find(
      (p) => p.id === (selectedFrom ?? editing?.from ?? page.from),
    ) ?? page.data.sources[0],
  );
  const ships = $derived(selectedShips ?? editing?.ships ?? {});
  const available = $derived.by(() => {
    const stock = { ...source?.ships };
    if (editing && source?.id === editing.from)
      for (const [key, n] of Object.entries(editing.ships ?? {}))
        stock[key] = (stock[key] ?? 0) + n;
    return Object.entries(stock).filter(([key, n]) => n > 0 && canFly(key));
  });
  const chosen = $derived(
    Object.fromEntries(
      available.map(([key, n]) => [
        key,
        Math.min(n, Math.max(0, Math.trunc(ships[key] ?? 0))),
      ]),
    ),
  );
  const fuel = $derived(
    source && Object.values(chosen).some((n) => n > 0)
      ? fuelFor(chosen, distance(source, plan.destination), UNION_PLAN_SPEED)
      : 0,
  );
</script>

{#if source}
  <div class="mt10" id={'union-contribution-' + plan.id}>
    <h3>{editing ? 'Flottenbeitrag bearbeiten' : 'Flotte hinzufügen'}</h3>
    <label>
      Startort
      <select
        value={source.id}
        onchange={(event) => {
          selectedFrom = event.currentTarget.value;
          selectedShips = {};
        }}
      >
        {#each page.data.sources as p (p.id)}
          <option value={p.id}
            >{p.name}{p.kind === 'moon' ? ' (Mond)' : ''} {coords(p)}</option
          >
        {/each}
      </select>
    </label>
    <input type="hidden" name="from" value={source.id} />
    <div class="union-table">
      <table class="mt">
        <thead
          ><tr
            ><th>Schiff</th><th>Verfügbar auf {source.name}</th><th>Anzahl</th
            ></tr
          ></thead
        >
        <tbody>
          {#each available as [key, n] (key)}
            <tr
              ><td>{text(key)?.n ?? key}</td><td>{fmt(n)}</td><td>
                <input
                  type="number"
                  min="0"
                  max={n}
                  step="1"
                  data-union-ship={key}
                  aria-label={'Anzahl ' + (text(key)?.n ?? key)}
                  value={chosen[key]}
                  oninput={(event) =>
                    (selectedShips = {
                      ...ships,
                      [key]: event.currentTarget.valueAsNumber || 0,
                    })}
                />
                <button
                  class="small"
                  onclick={() => (selectedShips = { ...ships, [key]: n })}
                  >max</button
                >
              </td></tr
            >
          {/each}
        </tbody>
      </table>
    </div>
    {#if !available.length}<p class="dim">
        An diesem Startort sind keine Schiffe verfügbar.
      </p>{/if}
    <p class="notice">{UNION_RESERVATION_HELP}</p>
    <details class="mt">
      <summary
        >Treibstoffverbrauch <b>{fmt(fuel)} Promethium</b>
        <span aria-label="Hinweis">?</span></summary
      >
      <p>{UNION_FUEL_HELP}</p>
    </details>
    <div class="mt10">
      <button
        data-act="saveUnionContribution"
        data-id={plan.id}
        data-contribution={editing?.id}
        disabled={!fuel}
      >
        {editing
          ? 'Änderungen speichern'
          : 'Flotte von ' + source.name + ' hinzufügen'}
      </button>
      <button class="small" onclick={() => (unionEditor.plan = '')}
        >Abbrechen</button
      >
    </div>
  </div>
{/if}

<style>
  .union-table {
    overflow-x: auto;
  }
  input[type='number'] {
    width: 6rem;
  }
</style>
