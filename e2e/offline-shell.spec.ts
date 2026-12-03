// The page without a connection (#482 D4; owner, 2026-12-03): the worker
// keeps the shell of the build; a page loaded again without a connection
// shows the shell and the notice of #409 within a second, not the login, and
// plays on once the connection is back.
import { expect, test } from '@playwright/test';
import { buildOf, register, uniqueName } from './helpers.ts';

test.use({ serviceWorkers: 'allow' });

const NOTICE =
  'Keine Verbindung zum Server. Aktionen werden erst wieder gesendet, wenn die Verbindung zurück ist.';

test('a page loaded again without a connection shows the shell and the notice within a second, and plays on when the connection is back', async ({
  page,
  context,
}) => {
  await register(page, uniqueName('Offline'));
  // The worker has installed the shell of this build and holds the page.
  const build = await buildOf(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(async (name) => {
        const cache = await caches.open(name);
        return (await cache.keys()).length;
      }, build),
    )
    .toBeGreaterThanOrEqual(4);
  expect(await page.evaluate(() => caches.keys())).toEqual([build]);
  // The worker answers the page of this tab.
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);

  await context.setOffline(true);
  const started = performance.now();
  await page.reload();
  const notice = page.getByRole('status').filter({ hasText: NOTICE });
  await expect(notice).toBeVisible();
  const shown = Math.round(performance.now() - started);
  console.log(`offline reload to shell and notice: ${shown} ms`);
  expect(shown).toBeLessThan(1000);
  // The shell: the header of the page, and no login for a session that is only out of reach.
  await expect(page.locator('.logo')).toContainText('NOVA IMPERIUM');
  await expect(page.locator('.auth')).toHaveCount(0);

  await context.setOffline(false);
  await expect(notice).toBeHidden({ timeout: 20000 });
  await expect(page.locator('#resbar')).not.toBeEmpty();
});
