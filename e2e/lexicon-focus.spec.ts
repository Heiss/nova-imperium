// The side panel of the Lexicanum keeps away from the focus of the list
// (#514, owner, 2026-11-30): it takes the focus only when a different
// article opens, not on every render. The clock renders a list every second;
// before the fix each render moved the focus to the panel, so the planet
// choice `#planet_select` closed by itself and no field of the list kept the
// focus. A click on an option of a native `<select>` is not reliable in
// Playwright, so the test checks the focus, and switches the planet with
// `selectOption`. Desktop only: the panel opens above 760 px.
import { expect, test } from '@playwright/test';
import { openAllRows, register, seed, uniqueName, watch } from './helpers.ts';

const panel = '#lexicanum-panel';

test('the planet choice and a field of the shipyard keep the focus while the side panel is open; another article takes it (#514)', async ({
  page,
}) => {
  const w = watch(page);
  const name = uniqueName('Fokus');
  await register(page, name);
  seed({
    name,
    b: { robot: 2, yard: 8, lab: 7 },
    research: { impulse: 6, plasma: 5 },
    res: { m: 200000, c: 200000, d: 100000 },
    // The colony has the shipyard too, so the list of the other planet still
    // holds the „?“ that opened the panel: the panel closes when its list is
    // gone (src/client/views/lexicanum.ts), which the state of a planet
    // without it does as soon as it is drawn.
    colony: { b: { robot: 2, yard: 8, lab: 7 } },
  });
  await page.goto('/?view=shipyard');
  await openAllRows(page);
  const choice = page.locator('#planet_select');
  await expect(choice.locator('option')).toHaveCount(2);

  // A „?“ opens the article in the side panel, which takes the focus.
  await page
    .getByRole('button', { name: 'Erklärung zu Belagerungsbomber' })
    .click();
  await expect(page.locator(panel)).toBeVisible();
  await expect(page.locator(panel)).toBeFocused();

  // The planet choice keeps the focus over the ticks of the clock.
  await choice.focus();
  await page.waitForTimeout(2500);
  await expect(choice).toBeFocused();

  // So does a number field of the list, with what was typed.
  const field = page.locator('#q_bb');
  await field.fill('3');
  await expect(field).toBeFocused();
  await page.waitForTimeout(2500);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('3');

  // Another article takes the focus. Its „?“ lies under the open panel,
  // so the keyboard opens it, as a player without a mouse would.
  const bomber = page.getByRole('button', {
    name: 'Erklärung zu Belagerungsbomber',
  });
  const own = await bomber.getAttribute('id');
  const another = await page
    .locator('[id^="exq_"]')
    .evaluateAll(
      (buttons, skip) =>
        buttons.map((b) => b.id).find((id) => id && id !== skip)!,
      own,
    );
  await page.locator(`#${another}`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(panel)).toBeFocused();

  // The other planet is chosen while the panel stays open.
  const before = await choice.inputValue();
  const other = await choice
    .locator('option')
    .evaluateAll(
      (options, shown) =>
        (options as HTMLOptionElement[]).find((o) => o.value !== shown)!.value,
      before,
    );
  const loaded = page.waitForResponse(
    (r) =>
      r.url().includes('/api/state') &&
      r.url().includes(`planet=${encodeURIComponent(other)}`),
  );
  await choice.selectOption(other);
  await expect(choice).toHaveValue(other);
  await loaded;
  // The list of the other planet is drawn with the „?“ of the open article.
  await expect(
    page.getByRole('button', { name: 'Erklärung zu Belagerungsbomber' }),
  ).toBeVisible();
  await expect(page.locator(panel)).toBeVisible();
  expect(w.problems).toEqual([]);
});
