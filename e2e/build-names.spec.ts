// The scripts, the style and the fonts of a build carry its id in their names
// and are served immutable; the page is revalidated (#482 D1, owner, 2026-12-03). A page of an older
// build is told so by the server (409), loads again once and plays on.
import { expect, test } from '@playwright/test';
import { buildOf, nav, register, uniqueName, watch } from './helpers.ts';

const IMMUTABLE = 'public, max-age=31536000, immutable';

test('the scripts, the style and the fonts have the build id in their names and are immutable; the page is revalidated', async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto('/');
  const script = await page.locator('script[type=module]').getAttribute('src');
  expect(script).toMatch(/^\/app\.[0-9a-f]{16}\.js$/);
  // The build id of the page is the suffix of the name.
  expect(await buildOf(page)).toBe(
    `nova-build-${script!.slice('/app.'.length, -'.js'.length)}`,
  );
  const entry = await page.request.get(script!);
  expect(entry.status()).toBe(200);
  expect(entry.headers()['cache-control']).toBe(IMMUTABLE);
  // The scripts the page loads lazily have the same suffix and the same header.
  const lazy = await page.request.get(
    `/assets/LevelTable.${script!.slice('/app.'.length)}`,
  );
  expect(lazy.status()).toBe(200);
  expect(lazy.headers()['cache-control']).toBe(IMMUTABLE);
  // The style and the fonts it names have the id too, and the same header; the
  // worker of Web Push keeps its name and is revalidated.
  const suffix = script!.slice('/app.'.length, -'.js'.length);
  const style = await page.locator('link[rel=stylesheet]').getAttribute('href');
  expect(style).toBe(`/style.${suffix}.css`);
  const sheet = await page.request.get(style!);
  expect(sheet.headers()['cache-control']).toBe(IMMUTABLE);
  const fonts = [...(await sheet.text()).matchAll(/url\('([^']+\.woff2)'\)/g)];
  expect(fonts.length).toBeGreaterThan(0);
  for (const [, font] of fonts) {
    expect(font).toContain(`.${suffix}.woff2`);
    const face = await page.request.get(font!);
    expect(face.status()).toBe(200);
    expect(face.headers()['cache-control']).toBe(IMMUTABLE);
  }
  const worker = await page.request.get('/push-worker.js');
  expect(worker.headers()['cache-control']).toBe('no-cache');
  expect(worker.headers()['etag']).toBeTruthy();
  // The page itself: an ETag, no-cache, and 304 to a request that has it.
  const first = await page.request.get('/');
  expect(first.headers()['cache-control']).toBe('no-cache');
  const etag = first.headers()['etag']!;
  expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
  const again = await page.request.get('/', {
    headers: { 'if-none-match': etag },
  });
  expect(again.status()).toBe(304);
  expect(problems.problems).toEqual([]);
});

test('a page of an older build loads again once and plays on', async ({
  page,
}) => {
  const problems = watch(page);
  const name = uniqueName('Neubau');
  await register(page, name);
  await nav(page, 'buildings');
  const script = await page.locator('script[type=module]').getAttribute('src');

  // The server answers the next action as it does to an older build (409).
  let stale = true;
  await page.route('**/api/action', async (route) => {
    if (!stale) return route.continue();
    stale = false;
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'Eine neue Version ist da.',
        code: 'STALE_BUILD',
      }),
    });
  });
  const loads: string[] = [];
  page.on('request', (request) => {
    if (
      request.isNavigationRequest() &&
      new URL(request.url()).pathname === '/'
    )
      loads.push(request.url());
  });
  await page.click('[data-act=build][data-k=metal]');
  // The page loads again by itself; the answer to the action was not the
  // game's, so the build was not started (the button is there again).
  await expect.poll(() => loads.length).toBe(1);
  await expect(page.locator('h2')).toContainText('Gebäude');
  // The script is the same one: only the page was loaded again. (Playwright
  // turns the cache of the browser off while a route is set, so the
  // validators are checked on the page in the test above.)
  expect(await page.locator('script[type=module]').getAttribute('src')).toBe(
    script,
  );
  // The game goes on: the same action now runs.
  await page.click('[data-act=build][data-k=metal]');
  await expect(page.getByText('Ausbau auf Stufe 1')).toBeVisible();
  expect(
    problems.problems.filter((problem) => !problem.includes('409')),
  ).toEqual([]);
});
