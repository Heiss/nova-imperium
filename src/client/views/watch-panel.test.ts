// The panel of the scan of an Auspex-Sondenschiff (#747) in the fleet view:
// what the ship has left, the flights it saw and the button to close it.
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { stripComments } from '../../test/markup.ts';
import { watchOf, watchPanel } from '../logic/sonar-watch.ts';
import WatchPanel from './WatchPanel.svelte';

const answer = {
  fleet: 'f1',
  place: 'p1_1_9',
  range: 3,
  probes: 40,
  tank: 80_000,
  flights: [
    { ships: { recycler: 3 }, from: 'p1_2_3', to: 'p1_3_3', arr: 5_000 },
  ],
};

const shown = (over: object = {}): string =>
  stripComments(
    render(WatchPanel, {
      props: {
        panel: watchPanel(watchOf({ watch: { ...answer, ...over } })!, 0),
      },
    }).body,
  );

describe('the panel of the scan', () => {
  it('shows what is left, the flights and the button to close it', () => {
    const html = shown();
    expect(html).toContain('id="watch"');
    expect(html).toContain('Flüge im Bereich von 3 Systemen');
    expect(html).toContain('An Bord: 40 Spähschädel');
    expect(html).toContain('[1:2:3]');
    expect(html).toContain('[1:3:3]');
    expect(html).toContain('data-act="sonarwatchClose"');
  });

  it('says so when the scan saw no flight', () => {
    expect(shown({ flights: [] })).toContain('Keine Flüge erfasst.');
  });
});
