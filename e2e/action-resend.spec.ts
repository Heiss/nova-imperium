// A lost answer of an action is sent again with the same key, and the action
// runs once (#482, D3; #450): the server runs the click, the answer is
// dropped on the way, the page stops waiting after 15 s, sends the action
// again after 2 s and gets the answer of the first run.
import { expect, test } from '@playwright/test';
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

test('after 3 s of a repetition one notice shows which one runs, the button stays locked, and the answer removes it (#482, D3)', async ({
  page,
}) => {
  const watcher = watch(page);
  await page.clock.install();
  const name = uniqueName('Hinweis');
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
  // The first try (15 s) and the pause (2 s): repetition 1 starts, no notice yet.
  await page.clock.fastForward(15000);
  await page.clock.fastForward(2000);
  await expect.poll(() => posts.length).toBe(2);
  // The exact second is in the unit tests: the clock of the page also runs by itself.
  await page.clock.fastForward(2000);
  await expect(note).toHaveCount(0);
  await page.clock.fastForward(1500);
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText('Wird erneut gesendet … (Versuch 1 von 3)');
  // The button is locked and keeps its text: another click sends nothing.
  await order.click();
  expect(posts).toHaveLength(2);
  // Repetition 1 ends after 8 s, 5 s of pause, repetition 2 is answered.
  await page.clock.fastForward(5000);
  await page.clock.fastForward(5000);
  await expect.poll(() => posts.length).toBe(3);
  await expect(page.locator('.toast').last()).toContainText(
    'in Auftrag gegeben.',
  );
  await expect(note).toHaveCount(0);
  expect(new Set(posts).size).toBe(1);
  expect(watcher.problems).toEqual([]);
});
