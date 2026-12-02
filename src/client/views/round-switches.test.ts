// Every switch of the round that turns a feature off hides it (#404; owner,
// 2026-11-25, 112a to 114a): a feature switched off is hidden, not shown as
// closed. A view and its Lexicanum page name their switches (`switch`,
// #579); the rule that follows (offered while one of them is on) hides the
// menu entry, the tab of a phone, the address and the mount
// (registry.test.ts) and the page (logic/lexicanum.ts). Which switch gates
// what, and the views and pages without one, are checked in
// src/test/feature-switches.test.ts.
import { describe, expect, it } from 'vitest';
import { PAGES } from '../../core/lexicon/pages/index.ts';
import { defaultRound } from '../../core/lexicon/state.ts';
import {
  ROUND_SETTINGS,
  type RoundRules,
  SWITCH_NAMES,
} from '../../core/round.ts';
import type { ClientView } from './contract.ts';
import { offered } from './offered.ts';
import { CLIENT_VIEWS } from './views.gen.ts';

const VIEWS: readonly ClientView[] = CLIENT_VIEWS.flatMap(
  ([, list]): readonly ClientView[] => list,
);

/** The switches of a view or a page, as a list. */
const own = (bound: string | readonly string[] | undefined): string[] =>
  bound === undefined ? [] : typeof bound === 'string' ? [bound] : [...bound];

/** The round with every switch at a value: on (true, 1) or off. */
function roundWith(on: (name: string) => boolean): RoundRules {
  const round = { ...defaultRound() } as unknown as Record<string, unknown>;
  for (const s of ROUND_SETTINGS.filter((x) => SWITCH_NAMES.includes(x.name)))
    round[s.name] = s.kind === 'switch' ? on(s.name) : Number(on(s.name));
  return round as unknown as RoundRules;
}

const BOUND = VIEWS.filter((v) => v.switch !== undefined);

describe('the switches of the round (#404, #579)', () => {
  it('bind views: the marketplace, the guilds and the rewards at least', () => {
    expect(BOUND.map((v) => v.key).sort()).toEqual(
      expect.arrayContaining(['achievements', 'guilds', 'market']),
    );
  });

  it('hide a view while all its switches are off, for every player and the admin, and offer it while one is on', () => {
    for (const view of BOUND) {
      const names = own(view.switch);
      // Every combination of its own switches, all the others on.
      for (let bits = 0; bits < 2 ** names.length; bits++) {
        const on = (name: string): boolean =>
          !names.includes(name) || ((bits >> names.indexOf(name)) & 1) === 1;
        const round = roundWith(on);
        for (const admin of [false, true])
          expect(
            offered(view.key, round, admin),
            `${view.key} ${bits} ${admin}`,
          ).toBe(bits !== 0);
      }
    }
  });

  it('offer every view with every switch on, as before (#404)', () => {
    const round = roundWith(() => true);
    for (const view of VIEWS)
      if (view.key !== 'admin')
        for (const admin of [false, true])
          expect(offered(view.key, round, admin), view.key).toBe(true);
  });

  it('hide the Lexicanum page of a view by the same switches (113a)', () => {
    for (const view of BOUND)
      expect(
        PAGES.some(
          (p) =>
            JSON.stringify(own(p.switch).sort()) ===
            JSON.stringify(own(view.switch).sort()),
        ),
        `the Lexicanum page of ${view.key}`,
      ).toBe(true);
  });
});

// „Highscore zeigt“ (#422, 175a, 176a) has three values, so it is no switch
// of the list above; „nichts“ turns the Highscore off.
describe('„Highscore zeigt“ (#422)', () => {
  it('hides the Highscore with „nichts“ only, for every player and the admin', () => {
    const rule = VIEWS.find((v) => v.key === 'highscore')!.offered!;
    expect(typeof rule).toBe('function');
    for (const admin of [false, true]) {
      for (const shows of [0, 1])
        expect(
          rule(
            { ...defaultRound(), highscoreShows: shows } as RoundRules,
            admin,
          ),
        ).toBe(true);
      expect(
        rule({ ...defaultRound(), highscoreShows: 2 } as RoundRules, admin),
      ).toBe(false);
    }
  });
});
