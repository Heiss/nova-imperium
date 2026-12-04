// The symbol of a Trümmerfeld on the Sternenkarte is a button with a popover
// (#717; owner, 2026-12-03): a tap shows its content, a second tap or a tap
// outside closes it, Enter and Space toggle it, the touch target is at least
// 44 px on a phone, and „Bergung“ stays as it was.
import { expect, test, type Page } from '@playwright/test';
import {
  galaxyAction,
  galaxyRow,
  logout,
  register,
  seed,
  uniqueName,
  watch,
} from './helpers.ts';
import { openSystemOf } from './fleet-helpers.ts';

const CONTENT = 'Trümmerfeld: 1.800 Adamant, 600 Psikristall';

/** A player who looks at the row of another player whose planet has a field. */
async function atTheField(page: Page, prefix: string) {
  const watcher = watch(page);
  const owner = uniqueName(`${prefix}W`);
  const viewer = uniqueName(`${prefix}B`);
  await register(page, owner);
  await logout(page);
  await register(page, viewer);
  // The fields of the seed command are short keys (e2e/seed/).
  seed({
    name: owner,
    ...Object.fromEntries([
      [
        'debris',
        Object.fromEntries([
          ['m', 1800],
          ['c', 600],
        ]),
      ],
    ]),
  });
  seed({ name: viewer, ships: { recycler: 1 } });
  await page.reload();
  await openSystemOf(page, owner);
  const symbolRow = galaxyRow(page, owner);
  const symbol = symbolRow.getByRole('button', { name: CONTENT });
  const popover = page.getByRole('status').filter({ hasText: CONTENT });
  return { watcher, symbolRow, symbol, popover };
}

test('a tap on the symbol of a Trümmerfeld shows its content; a second tap or a tap outside closes it; the target is 44 px (#717) @phone', async ({
  page,
}) => {
  const { watcher, symbolRow, symbol, popover } = await atTheField(
    page,
    'TapH',
  );
  await expect(symbol).toBeVisible();
  const area = (await symbol.boundingBox())!;
  expect(area.width).toBeGreaterThanOrEqual(44);
  expect(area.height).toBeGreaterThanOrEqual(44);
  await expect(symbol).toHaveAttribute('aria-expanded', 'false');
  await expect(popover).toHaveCount(0);

  await symbol.tap();
  await expect(symbol).toHaveAttribute('aria-expanded', 'true');
  await expect(popover).toBeVisible();
  // The whole popover is on the screen.
  const shown = (await popover.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(shown.x).toBeGreaterThanOrEqual(0);
  expect(shown.x + shown.width).toBeLessThanOrEqual(width);

  await symbol.tap();
  await expect(popover).toHaveCount(0);
  await expect(symbol).toHaveAttribute('aria-expanded', 'false');

  await symbol.tap();
  await expect(popover).toBeVisible();
  await page.locator('h2').first().tap();
  await expect(popover).toHaveCount(0);

  // „Bergung“ is where it was: in the sheet of the symbolRow.
  await expect(await galaxyAction(page, symbolRow, 'Bergung')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  expect(watcher.problems).toEqual([]);
});

test('the symbol is focusable and Enter and Space toggle the popover (#717)', async ({
  page,
}) => {
  const { watcher, symbol, popover } = await atTheField(page, 'TasteD');
  await symbol.focus();
  await expect(symbol).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(popover).toBeVisible();
  // The focus stays on the button over the render of the popover.
  await expect(symbol).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(popover).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(popover).toBeVisible();
  await page.keyboard.press('Space');
  await expect(popover).toHaveCount(0);
  expect(watcher.problems).toEqual([]);
});

test('on the desktop the hover tooltip stays and a click opens and closes the popover; „Bergung“ stays (#717)', async ({
  page,
}) => {
  const { watcher, symbolRow, symbol, popover } = await atTheField(
    page,
    'KlickD',
  );
  await expect(symbolRow.locator('img.debris')).toHaveAttribute(
    'title',
    CONTENT,
  );
  await symbol.click();
  await expect(popover).toBeVisible();
  await symbol.click();
  await expect(popover).toHaveCount(0);
  await symbol.click();
  await expect(popover).toBeVisible();
  await page.locator('h2').first().click();
  await expect(popover).toHaveCount(0);
  await expect(await galaxyAction(page, symbolRow, 'Bergung')).toBeVisible();
  expect(watcher.problems).toEqual([]);
});
