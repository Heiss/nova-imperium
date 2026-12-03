// The installable app: the home-screen offer on a phone and the
// announcement that the push worker shows; the worker keeps the shell of the
// page and nothing of the game.
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('offers home-screen installation on a phone @phone', async ({ page }) => {
  await page.goto('/');
  const offer = page.locator('#pwa-offer');
  await expect(offer).toBeVisible();
  await offer.getByRole('button', { name: 'App installieren' }).click();
  await expect(
    page.getByText('Zum Spielen brauchst du eine Internetverbindung.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await offer.getByRole('button', { name: 'Später' }).click();
  await expect(offer).toBeHidden();
  await page.reload();
  await expect(page.locator('.auth')).toBeVisible();
  await expect(offer).toBeHidden();
});

test('displays an announcement received by the push worker', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['notifications']);
  await page.goto('/');
  const cdp = await context.newCDPSession(page);
  const registrationId = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const current = registrations.find((item) => !item.isDeleted);
      if (current) resolve(current.registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/push-worker.js');
    await navigator.serviceWorker.ready;
  });
  // The page registers the worker itself once it has loaded (#482 D4), so it
  // may be there before this test looks: poll the context, not an event.
  await expect.poll(() => context.serviceWorkers().length).toBeGreaterThan(0);
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const scope = globalThis as unknown as {
      registration: ServiceWorkerRegistration;
      testNotification?: { title: string; body?: string; data: unknown };
    };
    scope.registration.showNotification = async (title, options) => {
      scope.testNotification = {
        title,
        body: options?.body,
        data: options?.data,
      };
    };
  });
  const text = 'Servernachricht: Wartung';
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await registrationId,
    data: JSON.stringify({
      title: text,
      view: 'messages',
      tag: 'announcement-test',
    }),
  });
  await expect
    .poll(() =>
      worker.evaluate(() => Reflect.get(globalThis, 'testNotification')),
    )
    .toEqual({ title: 'Nova Imperium', body: text, data: 'messages' });
  // The worker keeps the files of the shell, none of the game's calls.
  const kept = await page.evaluate(async () => {
    const files: string[] = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        files.push(new URL(request.url).pathname);
    return files;
  });
  expect(kept).toContain('/');
  expect(kept.filter((file) => file.startsWith('/api/'))).toEqual([]);
});
