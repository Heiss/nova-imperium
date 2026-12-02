// The presets of the round settings (#441, owner, 2026-11-27): the row
// „Voreinstellung“ with „Standard“ in the tab „Universum“ and in the dialog
// „Neue Runde“. A click asks first; „Abbrechen“ changes no field,
// „Umstellen“ fills the fields with the defaults and saves nothing (a reload
// shows the saved value); only the save applies them. Under „Universum“ the
// preset also sets the base values of the universe to the defaults of
// version 1 (owner, 2026-11-28). The universe is shared by the specs, so the
// spec never saves those: it puts back every value the page showed but the
// cap of the moon chance, the setting it owns, and saves only that (review
// of #498). The refusal of a too small universe is the server's
// (server/game/admin.test.ts). The dialog „Neue Runde“ is filled and closed
// without a new round; the cap is put back at the end.
import { expect, test, type Page } from '@playwright/test';
import { UNIVERSE_SPECS } from '../src/core/universe.ts';
import { E2E_UNIVERSE } from './env.ts';
import { cli, nav, register, uniqueName, watch } from './helpers.ts';

const CAP = 'Mondchance höchstens (%)';
/** Every row of „Universum“ but the cap: a preset sets them all (owner, 2026-11-28). */
const OTHER_KEYS = UNIVERSE_SPECS.map((s) => s.key).filter(
  (k) => k !== 'roundMoonChanceMax',
);
const QUESTION =
  'Sollen die Einstellungen auf die Voreinstellung „Standard“ umgestellt werden? Achtung: Erst „Speichern“ unten übernimmt die Änderung.';

async function universe(page: Page) {
  await nav(page, 'admin');
  await page.getByRole('tab', { name: 'Universum' }).click();
  return page.locator('#admin-panel-universe');
}

async function saveCap(page: Page, value: string): Promise<void> {
  const panel = await universe(page);
  await panel.getByLabel(CAP, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Einstellungen speichern' }).click();
  await expect(page.locator('.toast').last()).toContainText(
    'Einstellungen gespeichert.',
  );
}

test('the preset „Standard“ asks, fills the fields and saves only with „Speichern“ (#441)', async ({
  page,
}) => {
  const w = watch(page);
  const name = uniqueName('Regelwart');
  await register(page, name);
  cli('admin', name);
  await page.reload();
  try {
    await saveCap(page, '35');
    const panel = await universe(page);
    const cap = panel.getByLabel(CAP, { exact: true });
    const presets = panel.locator('[data-presets=universe]');
    await expect(
      presets.getByRole('heading', { name: 'Voreinstellung' }),
    ).toBeVisible();
    // „Abbrechen“ changes nothing; the focus moves into the question and
    // back to the button (review of #498).
    const standard = presets.getByRole('button', { name: 'Standard' });
    await standard.click();
    await expect(presets.getByRole('alertdialog')).toContainText(QUESTION);
    await expect(presets.getByRole('alertdialog')).toBeFocused();
    await presets.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(presets.getByRole('alertdialog')).toHaveCount(0);
    await expect(standard).toBeFocused();
    await expect(cap).toHaveValue('35');
    // „Umstellen“ fills the field and saves nothing: a reload shows 35.
    await presets.getByRole('button', { name: 'Standard' }).click();
    await presets.getByRole('button', { name: 'Umstellen' }).click();
    await expect(cap).toHaveValue('20');
    await expect(standard).toBeFocused();
    await page.reload();
    await expect(
      (await universe(page)).getByLabel(CAP, { exact: true }),
    ).toHaveValue('35');
    // The base values go to the defaults too; they are not saved here.
    const panel2 = await universe(page);
    const shown = await page.evaluate((keys) => {
      const value = (k: string) =>
        (document.getElementById(`set_${k}`) as HTMLInputElement).value;
      return Object.fromEntries(keys.map((k) => [k, value(k)]));
    }, OTHER_KEYS);
    const again = panel2.locator('[data-presets=universe]');
    await again.getByRole('button', { name: 'Standard' }).click();
    await again.getByRole('button', { name: 'Umstellen' }).click();
    const galaxies = panel2.getByLabel('Galaxien', { exact: true });
    const systems = panel2.getByLabel('Systeme je Galaxie', { exact: true });
    await expect(galaxies).toHaveValue('2');
    await expect(systems).toHaveValue('50');
    // With every other value put back, „Speichern“ applies only the cap.
    expect(shown.galaxies).toBe(String(E2E_UNIVERSE.galaxies));
    await page.evaluate((values) => {
      for (const [key, value] of Object.entries(values)) {
        const field = document.getElementById(`set_${key}`) as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, shown);
    await page.getByRole('button', { name: 'Einstellungen speichern' }).click();
    await expect(page.locator('.toast').last()).toContainText(
      'Einstellungen gespeichert.',
    );
    await page.reload();
    await expect(
      (await universe(page)).getByLabel(CAP, { exact: true }),
    ).toHaveValue('20');

    // In „Neue Runde“ the dialog's fields are filled; it is closed without a
    // new round. Opening it keeps a question open under „Universum“; one
    // question is open at a time, so a click in the dialog replaces it.
    await saveCap(page, '35');
    const panel3 = await universe(page);
    const row3 = panel3.locator('[data-presets=universe]');
    await row3.getByRole('button', { name: 'Standard' }).click();
    await panel3.getByRole('button', { name: 'Neue Runde starten' }).click();
    await expect(row3.getByRole('alertdialog')).toContainText(QUESTION);
    const modal = page.locator('#modal');
    const field = modal.getByLabel(CAP, { exact: true });
    await expect(field).toHaveValue('35');
    const row = modal.locator('[data-presets=round]');
    await row.getByRole('button', { name: 'Standard' }).click();
    await expect(row.getByRole('alertdialog')).toContainText(QUESTION);
    await row.getByRole('button', { name: 'Umstellen' }).click();
    await expect(field).toHaveValue('20');
    // Changed on purpose since #579: a live switch „An“/„Aus“.
    await expect(modal.getByLabel('Gilden (mit Chat)')).toHaveValue('1');
    await page.keyboard.press('Escape');
  } finally {
    try {
      await page.reload();
      await saveCap(page, '20');
    } finally {
      cli('unadmin', name);
    }
  }
  expect(w.problems).toEqual([]);
});
