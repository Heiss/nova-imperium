<script lang="ts">
  // The tab „Automatisierung“ (#468; coordinator, 2026-11-28, B1): the list
  // „auffällige Spieler“ (S2), then the server-wide settings by group, the
  // thresholds of the list and the brakes, each with what it does. They hold
  // across rounds; no preset and no „Neue Runde“ changes them.
  // features/bot-settings.ts saves them; a name opens the player's record.
  import {
    BOT_GROUPS,
    type BotSetting,
    type BotValues,
  } from '../../core/bot-brake.ts';
  import type { BotListEntry } from '../../core/state/bot-settings.ts';
  import { openAdminTab } from '../logic/admin-panels.svelte.ts';
  import { botForm } from '../logic/bot-form.svelte.ts';
  import { botListRows } from '../logic/bot-list.ts';
  import type { Players } from '../logic/types.ts';

  let {
    specs,
    values,
    list,
    players,
  }: {
    specs: readonly BotSetting[];
    values: BotValues;
    list: readonly BotListEntry[];
    players: Players;
  } = $props();
  const rows = $derived(botListRows(list, players));
  const groups = $derived(
    (Object.keys(BOT_GROUPS) as (keyof typeof BOT_GROUPS)[]).map((g) => ({
      key: g,
      heading: BOT_GROUPS[g],
      specs: specs.filter((s) => s.group === g),
    })),
  );
  const shown = (key: string): string =>
    botForm[key] ?? String(values[key] ?? '');
</script>

<h4>Auffällige Spieler</h4>
<p class="dim">
  Geprüft wird stündlich und beim Öffnen dieses Reiters, jeweils über die
  letzten 24 Stunden. Wer auf die Liste kommt, wird auf „Prüfen“ gesetzt; eine
  Bremse setzt nur die Spielleitung.
</p>
{#if rows.length}
  <ul data-admin="bot-list">
    {#each rows as row (row.player)}
      <li>
        <button
          type="button"
          class="small"
          onclick={() => openAdminTab('players', row.player)}>{row.name}</button
        >
        <span class="dim">{row.note}</span>
        <ul>
          {#each row.lines as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      </li>
    {/each}
  </ul>
{:else}
  <p data-admin="bot-list-empty">Zurzeit ist kein Spieler auffällig.</p>
{/if}
<p class="dim">
  Diese Einstellungen gelten für den ganzen Server und über alle Runden.
</p>
{#each groups as group (group.key)}
  <h4>{group.heading}</h4>
  {#each group.specs as s (s.key)}
    <p class="setting" data-bot-setting={s.key}>
      <label for="bot_{s.key}">{s.label}</label>
      {#if s.choices}
        <select
          id="bot_{s.key}"
          aria-describedby="bot_{s.key}_explain"
          value={shown(s.key)}
          onchange={(e) => (botForm[s.key] = e.currentTarget.value)}
        >
          {#each s.choices as c (c.value)}
            <option value={String(c.value)}>{c.label}</option>
          {/each}
        </select>
      {:else}
        <input
          id="bot_{s.key}"
          type="number"
          min={s.min}
          max={s.max}
          aria-describedby="bot_{s.key}_explain"
          value={shown(s.key)}
          oninput={(e) => (botForm[s.key] = e.currentTarget.value)}
        />
      {/if}
      <span class="dim" id="bot_{s.key}_explain">{s.explain}</span>
    </p>
  {/each}
{/each}
<button data-act="saveBotSettings">Automatisierung speichern</button>
