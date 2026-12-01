// The box „Gemeinsamer Internetanschluss“ of „Optionen“ (#540): a player
// reports a shared connection by name, the other sees the request and
// confirms it, and both see that it waits for the Spielleitung; a refused
// report (oneself) shows its message.
import { expect, test } from '@playwright/test';
import {
  lastToast,
  nav,
  optionsSection,
  register,
  uniqueName,
  watch,
} from './helpers.ts';

test('a shared connection is reported by one player and confirmed by the other (#540)', async ({
  page,
  browser,
}) => {
  const problems = watch(page).problems;
  const anna = uniqueName('Nachbarin');
  const bert = uniqueName('Nachbar');
  await register(page, anna);
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  const other = await context.newPage();
  const otherProblems = watch(other).problems;
  await register(other, bert);

  await nav(page, 'help');
  await optionsSection(page, 'Konto');
  const box = page.locator('.box').filter({
    has: page.locator('.hd', { hasText: 'Gemeinsamer Internetanschluss' }),
  });
  await expect(box).toContainText('Teilst du einen Internetanschluss');
  await box.getByLabel('Spielername').fill(anna);
  await box.getByRole('button', { name: 'Melden' }).click();
  await expect(lastToast(page)).toContainText('Das bist du selbst.');
  await box.getByLabel('Spielername').fill(bert);
  await box.getByRole('button', { name: 'Melden' }).click();
  await expect(lastToast(page)).toContainText(
    `Gemeinsamer Anschluss mit ${bert} gemeldet.`,
  );
  await expect(box).toContainText(
    `${bert}: wartet auf die Bestätigung des anderen Spielers`,
  );

  await nav(other, 'help');
  await optionsSection(other, 'Konto');
  const otherBox = other.locator('.box').filter({
    has: other.locator('.hd', { hasText: 'Gemeinsamer Internetanschluss' }),
  });
  await expect(otherBox).toContainText(`${anna}: bittet um deine Bestätigung`);
  await otherBox.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(lastToast(other)).toContainText(
    'Gemeinsamen Anschluss bestätigt.',
  );
  await expect(otherBox).toContainText(`${anna}: wartet auf die Spielleitung`);

  await page.reload();
  await nav(page, 'help');
  await optionsSection(page, 'Konto');
  await expect(box).toContainText(`${bert}: wartet auf die Spielleitung`);
  expect(problems).toEqual([]);
  expect(otherProblems).toEqual([]);
  await context.close();
});
