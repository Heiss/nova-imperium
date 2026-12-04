// A lazy script that does not load after a deploy (#482 D1; owner,
// 2026-12-03, Q39): handled like the 409 of the build check. The deploy
// renamed every file, so the script of a view opened late answers 404; the
// page asks the server once with its build id: a 409 loads the page again
// (or shows „Eine neue Version ist da.“ once it has), any other answer leaves
// the failure in the error log, and a failed script is never kept.
import { expect, test, type Page, type Route } from '@playwright/test';
import {
  buildOf,
  nav,
  openAllRows,
  register,
  seed,
  uniqueName,
} from './helpers.ts';

const GONE = (route: Route) =>
  route.fulfill({
    status: 404,
    contentType: 'text/plain; charset=utf-8',
    body: 'Nicht gefunden',
  });
const STALE = (route: Route) =>
  route.fulfill({
    status: 409,
    contentType: 'application/json',
    body: JSON.stringify({
      code: 'STALE_BUILD',
      error: 'Eine neue Version ist da.',
    }),
  });

const table = (page: Page) =>
  page.getByRole('button', {
    name: 'Stufenübersicht zu Adamant-Tiefbohrung',
    exact: true,
  });

/** A player on the buildings with the ▤ of a building. */
async function playerOnBuildings(page: Page): Promise<void> {
  const name = uniqueName('Alt');
  await register(page, name);
  seed({ name, ['b']: { metal: 3 } });
  await page.reload();
  await nav(page, 'buildings');
  await openAllRows(page);
}

/** What the page reports to the error log, and how often it loaded again. */
function watching(page: Page) {
  const reports: string[] = [];
  const loads = { count: 0 };
  page.on('request', (request) => {
    if (request.url().endsWith('/api/errors'))
      reports.push(request.postData() ?? '');
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) loads.count++;
  });
  return { reports, loads };
}

test('a script of an old build that answers 404 and a 409 of the check load the page again, and report nothing', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  await page.route('**/assets/*.js', GONE);
  let asked = 0;
  await page.route('**/api/account/policy', (route) => {
    // The first call after the failure is the check; the page after the reload asks too.
    return asked++ === 0 ? STALE(route) : route.continue();
  });
  await table(page).click();
  await expect.poll(() => seen.loads.count).toBeGreaterThan(0);
  await expect(page.locator('h2').first()).toBeVisible();
  expect(asked).toBeGreaterThan(0);
  expect(seen.reports).toEqual([]);
});

test('a page that has loaded again for this build shows the note instead, once', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  const build = await buildOf(page);
  await page.evaluate(
    (id) => sessionStorage.setItem('nova-build-reloaded', id),
    build,
  );
  await page.route('**/assets/*.js', GONE);
  await page.route('**/api/account/policy', STALE);
  const before = seen.loads.count;
  await table(page).click();
  const note = page.locator('#new-version');
  await expect(note).toContainText('Eine neue Version ist da.');
  await expect(
    note.getByRole('button', { name: 'Jetzt neu laden' }),
  ).toBeVisible();
  expect(seen.loads.count).toBe(before);
  expect(seen.reports).toEqual([]);
});

test('a script that is missing for another cause stays an error in the log, and the page is not loaded again', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  await page.route('**/assets/*.js', GONE);
  const before = seen.loads.count;
  await table(page).click();
  await expect.poll(() => seen.reports.length).toBe(1);
  expect(seen.reports[0]).toContain('"kind":"rejection"');
  expect(seen.reports[0]).toContain('dynamically imported module');
  await expect(page.locator('#new-version')).toHaveCount(0);
  expect(seen.loads.count).toBe(before);
});

test('a „?“ whose side panel did not load is handled again by the next click, not left dead', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  const explain = page.getByRole('button', { name: /^Erklärung zu / }).first();
  await page.route('**/assets/Lexicanum*.js', GONE);
  await explain.click();
  await expect.poll(() => seen.reports.length).toBe(1);
  await expect(page.locator('#lexicanum-panel')).toHaveCount(0);
  // The failed promise is not kept, so the click loads again and the failure is
  // handled again. The browser keeps a failed script for the document (it asks
  // the network no more), which is why only a reload helps.
  await explain.click();
  await expect.poll(() => seen.reports.length).toBe(2);
  await expect(page.locator('#lexicanum-panel')).toHaveCount(0);
});

test('the Lexicanum page that did not load for another cause says so, with a button that loads the page again and keeps the drafts (#718)', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  // What the page keeps over a reload is written to the storage of the tab
  // before it goes; the watchKept reports each write of that key to the test.
  const kept: string[] = [];
  await page.exposeFunction('recordKept', (value: string) => kept.push(value));
  const watchKept = () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name === 'nova-reload-kept')
        void Reflect.get(window, 'recordKept')(value);
      original.call(this, name, value);
    };
  };
  await page.evaluate(watchKept);
  await page.route('**/assets/Lexicanum*.js', GONE);
  await nav(page, 'lexicanum');
  await expect(
    page.getByText('Das Lexicanum konnte nicht geladen werden.'),
  ).toBeVisible();
  await expect(page.getByText('Lade …')).toHaveCount(0);
  await expect.poll(() => seen.reports.length).toBe(1);
  await expect(page.locator('#new-version')).toHaveCount(0);
  const before = seen.loads.count;
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => seen.loads.count).toBeGreaterThan(before);
  // Written before the page went: the forms and drafts of the page that loads again.
  expect(kept).toHaveLength(1);
  expect(JSON.parse(kept[0]!)).toEqual({
    forms: expect.any(Object),
    drafts: expect.any(Object),
  });
});

test('the Lexicanum page of an older build shows no failure: the page loads again', async ({
  page,
}) => {
  await playerOnBuildings(page);
  const seen = watching(page);
  await page.route('**/assets/Lexicanum*.js', GONE);
  let asked = 0;
  await page.route('**/api/account/policy', (route) =>
    asked++ === 0 ? STALE(route) : route.continue(),
  );
  const before = seen.loads.count;
  await nav(page, 'lexicanum');
  await expect.poll(() => seen.loads.count).toBeGreaterThan(before);
  await expect(
    page.getByText('Das Lexicanum konnte nicht geladen werden.'),
  ).toHaveCount(0);
  expect(seen.reports).toEqual([]);
});
