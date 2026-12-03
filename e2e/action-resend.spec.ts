// A lost answer of an action is sent again with the same key, and the action
// runs once (#482, D3; #450): the server runs the click, the answer is
// dropped on the way, the page stops waiting after 15 s, sends the action
// again after 2 s and gets the answer of the first run.
import { expect, test, type Page } from '@playwright/test';
import { buildOf, nav, register, seed, uniqueName, watch } from './helpers.ts';

test('a dropped answer is sent again with its key and the order is made once (#482, D3)', async ({
  page,
}) => {
  const watcher = watch(page);
  await page.clock.install();
  const name = uniqueName('Wieder');
  await register(page, name);
  // The fields of the seed command are short keys (e2e/seed/).
  seed({
    name,
    ...Object.fromEntries([
      [
        'b',
        Object.fromEntries([
          ['yard', 2],
          ['robot', 1],
        ]),
      ],
      [
        'res',
        Object.fromEntries([
          ['m', 100000],
          ['c', 100000],
          ['d', 100000],
        ]),
      ],
    ]),
  });
  await page.reload();
  const build = await buildOf(page);
  const queued = async (): Promise<number> => {
    const state = (await (
      await page.request.get('/api/state', {
        headers: { 'x-nova-build': build },
      })
    ).json()) as { planet: { sq: { n: number }[] } };
    return state.planet.sq.reduce((total, entry) => total + entry.n, 0);
  };
  expect(await queued()).toBe(0);

  const keys: (string | undefined)[] = [];
  let dropped = false;
  await page.route('**/api/action', async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    if (dropped) return route.continue();
    dropped = true;
    // The server runs the order; its answer never reaches the page.
    await route.fetch();
  });

  await nav(page, 'shipyard');
  await page.fill('#q_sat', '3');
  await page.click('[data-act=order][data-k=sat]');
  await expect.poll(() => keys.length).toBe(1);
  // 15 s without an answer, 2 s of pause: the second try goes out.
  await page.clock.fastForward(15000);
  await page.clock.fastForward(2000);
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.locator('.toast').last()).toContainText(
    'in Auftrag gegeben.',
  );
  // Three satellites, not six: the second request got the first answer.
  expect(await queued()).toBe(3);
  expect(watcher.problems).toEqual([]);
});

/** A player with a shipyard and stock, and the helpers the tests below share. */
async function shipyardPlayer(
  page: Page,
  prefix: string,
): Promise<{ queued: () => Promise<number> }> {
  const name = uniqueName(prefix);
  await register(page, name);
  // The fields of the seed command are short keys (e2e/seed/).
  seed({
    name,
    ...Object.fromEntries([
      [
        'b',
        Object.fromEntries([
          ['yard', 2],
          ['robot', 1],
        ]),
      ],
      [
        'res',
        Object.fromEntries([
          ['m', 100000],
          ['c', 100000],
          ['d', 100000],
        ]),
      ],
    ]),
  });
  await page.reload();
  const build = await buildOf(page);
  return {
    queued: async () => {
      const state = (await (
        await page.request.get('/api/state', {
          headers: { 'x-nova-build': build },
        })
      ).json()) as { planet: { sq: { n: number }[] } };
      return state.planet.sq.reduce((total, entry) => total + entry.n, 0);
    },
  };
}

test('3 s after the click „Wird gesendet …“ shows, a repetition shows its number in the same note, the button stays locked, and the answer removes it (#482, D3)', async ({
  page,
}) => {
  const watcher = watch(page);
  await page.clock.install();
  const { queued } = await shipyardPlayer(page, 'Hinweis');
  const posts: (string | undefined)[] = [];
  // The first two requests never get an answer; the third goes to the server.
  await page.route('**/api/action', async (route) => {
    posts.push(route.request().headers()['idempotency-key']);
    if (posts.length > 2) return route.continue();
  });
  await nav(page, 'shipyard');
  await page.fill('#q_sat', '3');
  const order = page.locator('[data-act=order][data-k=sat]');
  const note = page.locator('#resend-note');
  await order.click();
  await expect.poll(() => posts.length).toBe(1);
  // The clock of the page also runs by itself, so the exact second is in the unit tests.
  await page.clock.fastForward(1500);
  await expect(note).toHaveCount(0);
  await page.clock.fastForward(2000);
  await expect(note).toHaveText('Wird gesendet …');
  // The first try ends after 15 s, 2 s of pause, then repetition 1 starts with its number.
  await page.clock.fastForward(12000);
  await page.clock.fastForward(2000);
  await expect.poll(() => posts.length).toBe(2);
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText('Wird erneut gesendet … (Versuch 1 von 3)');
  // The button is locked and keeps its text: another click sends nothing.
  await order.click();
  expect(posts).toHaveLength(2);
  // The lock belongs to the action: a button rendered again (the view is left and
  // opened) is locked while the call is on its way.
  await nav(page, 'overview');
  await nav(page, 'shipyard');
  await page.fill('#q_sat', '3');
  await page.locator('[data-act=order][data-k=sat]').click();
  expect(posts).toHaveLength(2);
  // Repetition 1 ends after 8 s, 5 s of pause, repetition 2 is answered.
  await page.clock.fastForward(8000);
  await page.clock.fastForward(5000);
  await expect.poll(() => posts.length).toBe(3);
  await expect(page.locator('.toast').last()).toContainText(
    'in Auftrag gegeben.',
  );
  await expect(note).toHaveCount(0);
  expect(new Set(posts).size).toBe(1);
  expect(await queued()).toBe(3);
  expect(watcher.problems).toEqual([]);
});

test('a connection that is reset while the device is online is sent again with the same key and the order is made once (#482, D3, Q37)', async ({
  page,
}) => {
  const watcher = watch(page);
  await page.clock.install();
  const { queued } = await shipyardPlayer(page, 'Reset');
  const posts: (string | undefined)[] = [];
  await page.route('**/api/action', async (route) => {
    posts.push(route.request().headers()['idempotency-key']);
    if (posts.length === 1) return route.abort('connectionreset');
    return route.continue();
  });
  await nav(page, 'shipyard');
  await page.fill('#q_sat', '3');
  await page.click('[data-act=order][data-k=sat]');
  await expect.poll(() => posts.length).toBe(1);
  await page.clock.fastForward(2000);
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toBe(posts[0]);
  await expect(page.locator('.toast').last()).toContainText(
    'in Auftrag gegeben.',
  );
  expect(await queued()).toBe(3);
  expect(
    watcher.problems.filter((problem) => !/net::|Failed to load/.test(problem)),
  ).toEqual([]);
});

test('an order sent while the device is offline is not sent again, now or when it is back (#482, D3, O27)', async ({
  context,
  page,
}) => {
  await page.clock.install();
  const { queued } = await shipyardPlayer(page, 'Offline');
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/action')) posts.push(request.method());
  });
  await nav(page, 'shipyard');
  await page.fill('#q_sat', '3');
  await context.setOffline(true);
  await page.click('[data-act=order][data-k=sat]');
  await expect(page.locator('.toast.err')).toHaveCount(1);
  expect(posts).toHaveLength(1);
  await page.clock.fastForward(20000);
  await context.setOffline(false);
  await page.clock.fastForward(20000);
  expect(posts).toHaveLength(1);
  await expect(page.locator('#resend-note')).toHaveCount(0);
  expect(await queued()).toBe(0);
});
