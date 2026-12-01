// „Konto löschen“ of the open player record (#541): a reason and the name as
// the confirmation, for a player who is no admin, on the tab „Spieler“ only.
import { render } from 'svelte/server';
import { afterEach, describe, expect, it } from 'vitest';
import { stripComments } from '../../test/markup.ts';
import type { PlayerDetail, PlayerStats } from '../logic/admin-panels.ts';
import { panels } from '../logic/admin-panels.svelte.ts';
import AdminDelete from './AdminDelete.svelte';

const html = () => stripComments(render(AdminDelete).body);

const show = (admin: number, tab = 'players') => {
  panels.tab = tab as typeof panels.tab;
  panels.record = {
    person: { id: 'u_Anna', name: 'Anna', admin } as PlayerStats,
    detail: {} as PlayerDetail,
  };
};

afterEach(() => {
  panels.record = null;
  panels.tab = 'events';
});

describe('„Konto löschen“ in the player record (#541)', () => {
  it('asks for a reason and the name of the player', () => {
    show(0);
    const page = html();
    expect(page).toContain('data-admin="delete-account"');
    expect(page).toContain(
      '<input type="hidden" name="player" value="u_Anna"/>',
    );
    expect(page).toMatch(/Grund <input name="reason" maxlength="200" required/);
    expect(page).toMatch(
      /Name zur Bestätigung <input name="name" maxlength="40" autocomplete="off" required/,
    );
    expect(page).toContain(
      '<button class="red" type="submit">Konto löschen</button>',
    );
  });

  it('is not shown for an admin, on another tab or without a record', () => {
    show(1);
    expect(html()).not.toContain('Konto löschen');
    show(0, 'events');
    expect(html()).not.toContain('Konto löschen');
    panels.record = null;
    panels.tab = 'players';
    expect(html()).not.toContain('Konto löschen');
  });
});
