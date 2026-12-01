// One name per feature (#582; owner, 2026-12-01): the menu, the heading, the
// Lexicanum, the legend of the settings and the mission take the name from
// its one constant, so a rename is one change.
import { describe, expect, it } from 'vitest';
import { HOLD_NAME } from '../core/feature-names.ts';
import {
  roundHeading as holdHeading,
  roundSettings as holdSettings,
} from '../core/holding.ts';
import { lexiconPage as alliesPage } from '../core/lexicon/pages/allies.ts';
import { lexiconPage as marketPage } from '../core/lexicon/pages/market.ts';
import {
  roundHeading as marketHeading,
  roundSettings as marketSettings,
} from '../core/market.ts';
import { MARKET_NAME } from '../core/feature-names.ts';
import { MISSION } from '../core/missions.ts';
import { clientViews } from '../client/views/market.ts';

describe('one name per feature (#582)', () => {
  it('names the marketplace in its menu, Lexicanum page, settings and legend', () => {
    expect(MARKET_NAME).toBe('Marktplatz');
    expect(clientViews[0]?.menu.label).toBe(MARKET_NAME);
    expect(marketPage.page.title).toBe(MARKET_NAME);
    expect(marketHeading).toBe(MARKET_NAME);
    for (const setting of marketSettings)
      if ('group' in setting) expect(setting.group.legend).toBe(MARKET_NAME);
  });

  it('names „Wache stellen“ as a mission, a setting and in the Lexicanum', () => {
    expect(HOLD_NAME).toBe('Wache stellen');
    expect(MISSION.hold).toBe(HOLD_NAME);
    expect(holdHeading).toBe(HOLD_NAME);
    expect(holdSettings.find((s) => s.name === 'holdOn')?.label).toBe(
      HOLD_NAME,
    );
    expect(alliesPage.page.title).toBe(`${HOLD_NAME} und Verbandsangriff`);
  });
});
