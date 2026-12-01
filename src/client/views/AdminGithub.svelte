<script lang="ts">
  // The error reports to GitHub at the top of the tab „Fehler“ (#549): shown
  // only once the owner set up the GitHub App. Unconnected, „Mit GitHub
  // verbinden“; connected, since when and by whom, the switch „Fehler
  // automatisch an GitHub melden“, „Jetzt an GitHub melden“ and „Trennen“.
  // logic/github-report.svelte.ts holds the state and the calls. The texts
  // are [V].
  import { lockedSubmit } from '../logic/act-lock.ts';
  import { dt } from '../logic/format.ts';
  import {
    autoGithubReport,
    disconnectGithubReport,
    githubReport,
    loadGithubReport,
    reportToGithub,
    startGithubReport,
  } from '../logic/github-report.svelte.ts';

  // The state is read once; a redraw of the poll keeps it.
  if (githubReport.status === null) void loadGithubReport();
  const status = $derived(githubReport.status);
</script>

{#if status?.configured}
  <section data-admin="github" class="mt">
    <h4>Fehlerberichte an GitHub</h4>
    <p class="dim">
      Gemeldet werden nur technische Fehler ohne Namen, IDs, Koordinaten oder
      Adressen, als Fehlerberichte im Projekt des Spiels.
    </p>
    {#if status.connected}
      <p data-admin="github-status">
        Mit GitHub verbunden seit {dt(status.connected.since)}{status.connected
          .by
          ? ` von ${status.connected.by}`
          : ''}.
      </p>
      <label
        ><input
          type="checkbox"
          id="github-auto"
          checked={status.auto}
          onchange={(e) => void autoGithubReport(e.currentTarget.checked)}
        /> Fehler automatisch an GitHub melden</label
      >
      <form class="flex" onsubmit={lockedSubmit(() => reportToGithub())}>
        <button type="submit">Jetzt an GitHub melden</button>
        <button type="button" onclick={() => void disconnectGithubReport()}
          >Trennen</button
        >
      </form>
    {:else}
      <p data-admin="github-status">Nicht mit GitHub verbunden.</p>
      <button type="button" onclick={() => void startGithubReport()}
        >Mit GitHub verbinden</button
      >
    {/if}
    <p class="notice" role="status" hidden={githubReport.notice === null}>
      {githubReport.notice ?? ''}
    </p>
  </section>
{/if}
