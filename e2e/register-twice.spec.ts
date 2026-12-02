// A second registration in a page that is open already (#644): the link of
// the invitation only changes the hash of the page, which opens the form
// after a check of the token (watchLinks in boot.ts). A helper that fills the
// login form that is still there registers nobody, and a toast of the first
// registration lets the wait pass: the spec of the round archive then waited
// for a player who never came. The check is slowed down here, so the race is
// always lost without the wait for the form in `registerByMail`.
import { test } from '@playwright/test';
import { loginByCode, mailCli, registerByMail, uniqueName } from './helpers.ts';

test('registers a second player in the page of the first, whenever the invitation is checked', async ({
  page,
}) => {
  const first = uniqueName('Erster');
  const second = uniqueName('Zweiter');
  await registerByMail(page, first);
  await page.route('**/api/invite/check', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await registerByMail(page, second);
  await page.unroute('**/api/invite/check');
  // The account exists: it signs in.
  mailCli('admin', second);
  await loginByCode(page, second);
});
