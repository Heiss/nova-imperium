<script lang="ts">
  // The check of the open player record (#181; owner, 2026-11-14 and
  // 2026-11-21): since #468 a stage control (owner, 2026-11-28, decision 3),
  // „Aus“, „Prüfen“ or „Prüfen“ with a light or a strong brake, and while it
  // is on the hints since the switch-on, raw facts without a verdict
  // (logic/admin-panels.ts `botCheckBlock`). Its own block below the panel
  // „Diagnose und Protokoll“, so the record keeps its frozen reference of
  // #118.
  import { BOT_STAGES, type BotStage } from '../../core/bot-brake.ts';
  import { botCheckBlock } from '../logic/admin-panels.ts';
  import { panels, switchBotCheck } from '../logic/admin-panels.svelte.ts';

  const record = $derived(
    panels.activeTab === 'players' ? panels.record : null,
  );
  const check = $derived(
    record?.detail.botCheck ? botCheckBlock(record.detail.botCheck) : null,
  );
  // The stage the field shows: it follows the confirmed stage, the choice
  // sets it, and after the request it is the confirmed stage again, so a
  // refused change does not stay in the field.
  let chosen = $derived<BotStage>(check?.stage ?? 0);
</script>

{#if record && check}
  <section data-admin="bot-check">
    <h4>Automatisierung</h4>
    <label for="bot-check">Automatisierung prüfen</label>
    <select
      id="bot-check"
      value={String(chosen)}
      onchange={async (event) => {
        chosen = Number(event.currentTarget.value) as BotStage;
        await switchBotCheck(record.person.id, chosen);
        chosen = check?.stage ?? 0;
      }}
    >
      {#each BOT_STAGES as s (s.stage)}
        <option value={String(s.stage)}>{s.label}</option>
      {/each}
    </select>
    <p data-admin="bot-check-status">{check.status}</p>
    {#if check.on}
      <h5>Auffälligkeiten seit dem Einschalten</h5>
      <p class="dim">
        Nur Tatsachen, keine Bewertung. Ein Treffer der Aktionsgrenze wird
        höchstens einmal je Stunde vermerkt.
      </p>
      {#if check.empty}
        <p>{check.empty}</p>
      {:else}
        <ul data-admin="bot-hints">
          {#each check.lines as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      {/if}
    {/if}
  </section>
{/if}
