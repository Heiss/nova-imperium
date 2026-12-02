// The main planet (#221, okf/features/main-planet.md): a player makes a
// colony the main planet in the options („Hauptplanet“, „Ändern“); the
// choice is locked for the days of the round (7) with the date it is
// possible again, the server refuses another switch with that date, the
// Sternenkarte's link „zum Heimatsystem“ leads to the colony's system and
// the game shows the colony when no planet is selected. Desktop and phone,
// with axe on the options.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  cli,
  expectShownPlace,
  logout,
  nav,
  ownArea,
  register,
  seed,
  uniqueName,
  watch,
} from './helpers.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map(
    (violation) => `${violation.id}: ${violation.help}`,
  );
}

const lastToast = (page: Page): Locator => page.locator('.toast').last();

/** The coordinates of the shown planet, from the header. */
async function here(page: Page): Promise<{ g: number; s: number }> {
  const header = await page.locator('#pinfo').innerText();
  const [, g, s] = /\[(\d+):(\d+):\d+\]/.exec(header)!;
  return { g: Number(g), s: Number(s) };
}

/** A switch as from a device that still shows the old options. */
const refusal = (page: Page, main: string): Promise<string | undefined> =>
  page.evaluate(async (id) => {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-nova-build': document.documentElement.dataset.build ?? '',
      },
      body: JSON.stringify({ type: 'mainPlanet', main: id }),
    });
    return ((await response.json()) as { error?: string }).error;
  }, main);

async function mainPlanetFlow(page: Page): Promise<void> {
  const { problems } = watch(page);
  const player = uniqueName('Hauptwahl');
  const colony = uniqueName('Front');
  await register(page, player);
  const home = await here(page);
  const first = (await page.locator('#pinfo b').first().innerText()).trim();
  // The colony lies in the next system of the area of this test.
  const { s: system } = ownArea().system(1);
  seed({ name: player, colony: { g: home.g, s: system, p: 9, name: colony } });
  await page.reload();
  // With two places the header names the shown one only in its list (#241).
  await expectShownPlace(page, first);

  await nav(page, 'help');
  const select = page.getByLabel('Hauptplanet', { exact: true });
  const change = page.getByRole('button', { name: 'Ändern', exact: true });
  await expect(select.locator('option:checked')).toHaveText(
    new RegExp(`^${first} \\[.*\\] – Heimatplanet$`),
  );
  await expect(select.locator('option')).toHaveCount(2);
  await expect(
    page.getByText('Nach jedem Wechsel ist die Wahl 7 Tage gesperrt.'),
  ).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await select.selectOption({ label: `${colony} [${home.g}:${system}:9]` });
  await change.click();
  await expect(lastToast(page)).toContainText(
    `${colony} ist jetzt dein Hauptplanet.`,
  );
  // Locked: both disabled, with the date the choice is possible again.
  const lock = page.locator('#o_main_lock');
  await expect(lock).toHaveText(
    /^Wieder änderbar ab \d\d\.\d\d\.\d{4}, \d\d:\d\d$/,
  );
  await expect(select).toBeDisabled();
  await expect(change).toBeDisabled();
  await expect(select.locator('option:checked')).toHaveText(
    new RegExp(`^${colony} \\[`),
  );
  expect(await violations(page)).toEqual([]);
  const firstId = await select
    .locator('option', { hasText: 'Heimatplanet' })
    .getAttribute('value');
  expect(await refusal(page, firstId!)).toMatch(
    /^Der Hauptplanet ist gesperrt\. Wieder änderbar ab \d\d\.\d\d\.\d{4}, \d\d:\d\d\.$/,
  );

  // „zum Heimatsystem“ leads to the main planet's system.
  await nav(page, 'galaxy');
  await page.getByText('zum Heimatsystem').click();
  await expect(page.locator('#g_g')).toHaveValue(String(home.g));
  await expect(page.locator('#g_s')).toHaveValue(String(system));
  await expect(
    page.locator('table.gal tr').filter({ hasText: colony }),
  ).toBeVisible();

  // Without a selection the game shows the main planet.
  await page.goto('/');
  await expectShownPlace(page, colony);

  // A different player sees the chosen colony and can open its system.
  await logout(page);
  await register(page, uniqueName('Beobachter'));
  await nav(page, 'highscore');
  const playerRow = page.locator('.scores tr').filter({
    has: page.locator('td:nth-child(2)').filter({ hasText: player }),
  });
  await expect(playerRow.locator('.home')).toHaveText(colony);
  await playerRow.getByText(`[${home.g}:${system}:9]`, { exact: true }).click();
  await expect(page.locator('#g_g')).toHaveValue(String(home.g));
  await expect(page.locator('#g_s')).toHaveValue(String(system));
  expect(problems).toEqual([]);
}

test('the main planet is chosen in the options, locked and leads „zum Heimatsystem“', async ({
  page,
}) => {
  await mainPlanetFlow(page);
});

test('the main planet on a phone @phone', async ({ page }) => {
  await mainPlanetFlow(page);
});

for (const tag of ['', ' @phone']) {
  test(`the admin changes the lock in „Universum“ during the round, and „Neue Runde“ still offers it (#366)${tag}`, async ({
    page,
  }) => {
    const w = watch(page);
    const name = uniqueName('Sperre');
    await register(page, name);
    expect(cli('admin', name)).toContain(`${name} is now admin.`);
    await page.reload();
    await nav(page, 'admin');
    await page.getByRole('tab', { name: 'Universum' }).click();
    const panel = page.locator('#admin-panel-universe');
    const group = panel.locator('details.settings-group').filter({
      has: page.getByRole('heading', { name: 'Hauptplanet', exact: true }),
    });
    const lock = group.getByLabel(
      'Sperre nach einem Wechsel des Hauptplaneten (Tage)',
    );
    const before = await lock.inputValue();
    const next = before === '3' ? '4' : '3';
    const save = async (value: string): Promise<void> => {
      await lock.fill(value);
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/action') &&
          (response.request().postDataJSON() as { type?: string } | null)
            ?.type === 'settings',
      );
      await panel
        .getByRole('button', { name: 'Einstellungen speichern' })
        .click();
      expect((await saved).ok()).toBe(true);
      await expect(lastToast(page)).toContainText('gespeichert');
      await page.reload();
      await nav(page, 'admin');
      await page.getByRole('tab', { name: 'Universum' }).click();
      await expect(lock).toHaveValue(value);
    };
    try {
      await save(next);
      // „Neue Runde“ still offers it, with the value of the round.
      await panel.getByRole('button', { name: 'Neue Runde starten' }).click();
      await expect(page.locator('#modal #round-main-lock')).toHaveValue(next);
      await page.reload();
      await nav(page, 'admin');
      await page.getByRole('tab', { name: 'Universum' }).click();
    } finally {
      // The universe the other tests share gets its value back.
      await save(before);
    }
    expect(w.problems).toEqual([]);
  });
}
