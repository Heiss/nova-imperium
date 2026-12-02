// The form „Eingriff“ of a player record (#541; owner, 2026-12-01): „Konto
// löschen“ is its fourth choice; the field „Name zur Bestätigung“ is there
// only with that choice, and the form is not there for an admin.
import { render } from 'svelte/server';
import { afterEach, describe, expect, it } from 'vitest';
import { stripComments } from '../../test/markup.ts';
import type { PlayerStats } from '../logic/admin-panels.ts';
import { panels } from '../logic/admin-panels.svelte.ts';
import AdminDiagnostics from './AdminDiagnostics.svelte';

const html = () =>
  stripComments(
    render(AdminDiagnostics, { props: { players: {}, moonCap: 20 } }).body,
  );

const show = (admin: number) => {
  Object.assign(panels, {
    ['tab']: 'players',
    record: {
      person: { id: 'u_Anna', name: 'Anna', admin } as PlayerStats,
      detail: { days: [], suspension: null, planets: [] },
    },
  });
};

afterEach(() => {
  Object.assign(panels, { record: null, ['tab']: 'events' });
});

describe('the form „Eingriff“ (#541)', () => {
  it('offers „Konto löschen“ as the fourth choice, after „Freigeben“', () => {
    show(0);
    const page = html();
    expect(page).toMatch(
      /<option value="revokeSessions"[^>]*>Sitzungen beenden<\/option><option value="ban"[^>]*>Sperren<\/option><option value="unban"[^>]*>Freigeben<\/option><option value="delete"[^>]*>Konto löschen<\/option>/,
    );
    expect(page).toContain(
      '<input type="hidden" name="player" value="u_Anna"/>',
    );
    // The name to confirm only with „Konto löschen“ (the first choice is shown).
    expect(page).not.toContain('Name zur Bestätigung');
  });

  it('is not there for an admin', () => {
    show(1);
    expect(html()).not.toContain('id="moderation-form"');
  });
});
