<script lang="ts">
  // The panel of the last scan of an Auspex-Sondenschiff (#747) above the fleet
  // movements: what the ship has left and the flights it saw. „Schließen“
  // carries data-act, which features/fleet.ts handles.
  import { SONAR_PANEL } from '../../core/sonar-texts.ts';
  import type { WatchPanel } from '../logic/sonar-watch.ts';
  import ScanTable from './ScanTable.svelte';

  let { panel }: { panel: WatchPanel } = $props();
</script>

<div class="box scan-panel" id="watch">
  <div class="hd" id="watch-h" tabindex="-1">{panel.title}</div>
  <div class="bd">
    <p class="dim">{panel.left}</p>
    {#if panel.flights.length}
      <ScanTable flights={panel.flights} />
    {:else}
      <p class="dim">{SONAR_PANEL.none}</p>
    {/if}<button class="small" data-act="sonarwatchClose">
      {SONAR_PANEL.close}
    </button>
  </div>
</div>
