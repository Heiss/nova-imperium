import { expect, test } from '@playwright/test';
import { E2E_GITHUB_LOG } from './env.ts';
import { githubCalls } from './github.ts';
import { cli, nav, register, seed, uniqueName, watch } from './helpers.ts';

// The error reports to GitHub (#549; owner, 2026-12-01: E2E with a fake
// GitHub): the admin connects the App by the device flow, typing the code
// the panel shows, and reports a server error with the one button. The fake
// GitHub of e2e/github.ts answers the first poll „pending“, the second with
// a token; no request carries a secret.

test('the admin connects the GitHub App with a code and reports an error', async ({
  page,
}) => {
  const w = watch(page);
  const name = uniqueName('Melder');
  await register(page, name);
  seed({ name, serverError: 'E2E-Berichtfehler' });
  cli('admin', name);
  await page.reload();
  await nav(page, 'admin');
  await page.getByRole('tab', { name: 'Fehler' }).click();
  const block = page.locator('[data-admin=github]');
  await expect(block.getByText('Nicht mit GitHub verbunden.')).toBeVisible();

  await block.getByRole('button', { name: 'Mit GitHub verbinden' }).click();
  await expect(block.locator('[data-admin=github-code]')).toHaveText(
    'E2E-0001',
  );
  await expect(
    block.getByRole('link', { name: 'Code auf GitHub eingeben' }),
  ).toHaveAttribute('href', /\/login\/device$/);
  // The page polls at the pace of the fake (a second) until it is connected.
  await expect(
    block.getByText(/Mit GitHub verbunden seit .+ von /),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.toast').last()).toHaveText(
    'Mit GitHub verbunden.',
  );

  await block.getByRole('button', { name: 'Jetzt an GitHub melden' }).click();
  await expect(page.locator('.toast').last()).toHaveText(
    /An GitHub gemeldet|Nichts Neues zu melden/,
  );
  const calls = githubCalls(E2E_GITHUB_LOG);
  const created = calls.filter(
    (c) => c.method === 'POST' && c.path.endsWith('/issues'),
  );
  expect(
    created.some((c) => String(c.body.body).includes('E2E-Berichtfehler')),
  ).toBe(true);
  // The device flow asks with the client ID only; no issue carries a label
  // (the workflow of the repository sets it) or the name of the player.
  for (const c of calls) {
    expect(c.body).not.toHaveProperty('client_secret');
    expect(c.body).not.toHaveProperty('labels');
    expect(JSON.stringify(c.body)).not.toContain(name);
  }
  expect(calls.find((c) => c.path === '/login/device/code')?.body).toEqual({
    client_id: 'Iv1.e2e',
  });
  expect(w.problems).toEqual([]);
});
