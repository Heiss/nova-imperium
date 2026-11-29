<script lang="ts">
  // The tab „Automatisierung“ (#468, S1; coordinator, 2026-11-28, B1): the
  // server-wide values of the two brakes and the switch „Nachricht bei
  // Bremse“, each with what it does. They hold across rounds; no preset and
  // no „Neue Runde“ changes them. features/bot-settings.ts saves them.
  import type { BotSetting, BotValues } from '../../core/bot-brake.ts';
  import { botForm } from '../logic/bot-form.svelte.ts';

  let { specs, values }: { specs: readonly BotSetting[]; values: BotValues } =
    $props();
  const shown = (key: string): string =>
    botForm[key] ?? String(values[key] ?? '');
</script>

<p class="dim">
  Diese Einstellungen gelten für den ganzen Server und über alle Runden.
</p>
{#each specs as s (s.key)}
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
<button data-act="saveBotSettings">Automatisierung speichern</button>
