// The stage control and the brake of #468 (S1): the admin saves the
// server-wide settings of the tab „Automatisierung“ and brakes a player; the
// braked player's second action within the minimum gap is refused, with the
// hint of the brake while „Nachricht bei Bremse“ is on. The settings hold for
// the whole server, so the spec puts the message back to „Aus“; only a braked
// player meets them, and only this spec brakes one.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { BRAKE_REFUSAL } from '../src/core/bot-brake.ts';
import { cli, lastToast, nav, register, uniqueName, watch } from './helpers.ts';

test('the admin brakes a player; the player is refused within the gap, with the hint of the brake (#468)', async ({
  page,
  browser,
}) => {
  const w = watch(page);
  const name = uniqueName('Bremser');
  const pilot = uniqueName('Gebremst');
  const other = await browser.newPage();
  await register(other, pilot);
  await register(page, name);
  cli('admin', name);
  await page.reload();
  const automation = async (message: 'An' | 'Aus') => {
    await nav(page, 'admin');
    await page.getByRole('tab', { name: 'Automatisierung' }).click();
    const panel = page.locator('#admin-panel-automation');
    await panel.getByLabel('Nachricht bei Bremse').selectOption(message);
    await panel
      .getByRole('button', { name: 'Automatisierung speichern' })
      .click();
    await expect(lastToast(page)).toContainText('Automatisierung gespeichert.');
    return panel;
  };
  try {
    const panel = await automation('An');
    await expect(
      panel.getByLabel('Starke Bremse: Mindestabstand (s)'),
    ).toHaveValue('5');
    await expect(
      panel.getByText(
        'So viele Sekunden müssen bei starker Bremse mindestens zwischen zwei angenommenen Aktionen liegen; 0 heißt ohne Mindestabstand.',
      ),
    ).toBeVisible();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);

    await page.getByRole('tab', { name: 'Spieler', exact: true }).click();
    await page
      .locator('[data-admin=stats]')
      .getByRole('button', { name: pilot, exact: true })
      .click();
    const stage = page.getByLabel('Automatisierung prüfen');
    await stage.selectOption('Prüfen + starke Bremse');
    await expect(stage).toHaveValue('3');
    await expect(page.locator('[data-admin=bot-check-status]')).toContainText(
      'Geprüft seit',
    );

    // The braked player: the first action is taken, the next within 5 s refused.
    await nav(other, 'buildings');
    await other.click('[data-act=build][data-k=metal]');
    await expect(other.getByText('Ausbau auf Stufe 1')).toBeVisible();
    // „Abbrechen“ of that build is the next action, at once: refused.
    await other.click('[data-act=cancelBuild]');
    await expect(lastToast(other)).toContainText(BRAKE_REFUSAL);
    await expect(other.locator('[data-act=cancelBuild]')).toHaveCount(1);
  } finally {
    await automation('Aus');
    cli('unadmin', name);
    await other.close();
  }
  expect(w.problems).toEqual([]);
});
