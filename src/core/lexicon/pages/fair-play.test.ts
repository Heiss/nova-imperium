// The rule page „Fair spielen“ (#181, D5): the general rule, and the link to
// the page of the universe under „Siehe auch“.
import { describe, expect, it } from 'vitest';
import { defaultState } from '../state.ts';
import { ACCOUNT_RULE, page } from './fair-play.ts';

describe('the rule page „Fair spielen“ (#181)', () => {
  it('states the rule and links the page of the universe', () => {
    expect(page.id).toBe('rule-fair');
    expect(page.kind).toBe('rule');
    expect(page.seeAlso).toEqual(['rule-universe']);
    expect(JSON.stringify(page.sections(defaultState()))).toContain(
      'Das Spiel darf nicht von einer KI oder einem Programm bedient werden',
    );
    expect(JSON.stringify(page.sections(defaultState()))).toContain(
      'bekommst du einen Hinweis',
    );
  });
});

describe('the section on accounts (#540)', () => {
  it("has the owner's words, word for word, after the rule on automation", () => {
    expect(ACCOUNT_RULE).toBe(
      'Ein Konto gehört einer Person. Du darfst dein Konto nicht mit anderen teilen und nur ein Konto spielen. Teilst du einen Internetanschluss mit anderen Spielern, melde das in den Optionen. Die Spielleitung kann gemeinsame Anschlüsse und gleichzeitige Anmeldungen prüfen.',
    );
    const sections = page.sections(defaultState());
    expect(sections.map((part) => part.id)).toEqual(['automation', 'account']);
    expect(JSON.stringify(sections[1])).toContain(ACCOUNT_RULE);
    expect(page.keywords).toContain('Mehrfachkonten');
  });
});
