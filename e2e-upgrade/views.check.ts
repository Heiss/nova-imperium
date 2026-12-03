import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Every view of the game on the volume of the last release, after the upgrade
// (#653, layer 3). The players are the one docker/upgrade.sh registered with
// the last release and made admin, so the menu has every view, and the players
// of the seed of the last release (scripts/upgrade-seed.ts, in the volume
// before the old image started). The test fails on what a player would meet:
// an error in the console, an exception of the page, an answer 5xx of the
// server, a toast of an error.
const MAIL = process.env.UPGRADE_MAIL ?? 'http://localhost:8025';
// What docker/upgrade.sh saw of the planet at the registration, before the upgrade.
const BEFORE = process.env.UPGRADE_BEFORE ?? 'upgrade-from-planet.json';
// A folder: a screenshot of every view goes there (the night run keeps them).
const SHOTS = process.env.UPGRADE_SCREENSHOTS ?? '';
// What scripts/upgrade-seed.ts wrote: the seeded players (none when it is not there).
const VOLUME = process.env.UPGRADE_VOLUME ?? 'upgrade-seed/volume.json';

/** The code of the last mail of Mailpit, as docker/signin.sh finds it. */
async function mailCode(): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const answer = await fetch(`${MAIL}/api/v1/messages`);
    const found = /Anmeldecode lautet (\d{6})/.exec(await answer.text());
    if (found?.[1]) return found[1];
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`No mail with a login code in ${MAIL}.`);
}

/** The sign-in with the password and, while the mail code is on, the code from the mail. */
async function signIn(page: Page, player: Player): Promise<void> {
  await fetch(`${MAIL}/api/v1/messages`, { method: 'DELETE' }).catch(
    () => undefined,
  );
  await page.goto('/');
  await page.fill('#a_name', player.name);
  await page.fill('#a_pw', player.password);
  await page.click('button[type=submit]');
  const code = page.locator('#login_code');
  const menu = page.locator('#menu');
  await expect(code.or(menu)).toBeVisible();
  if (await code.isVisible()) {
    await code.fill(await mailCode());
    await page.click('button[type=submit]');
  }
  await expect(menu).toBeVisible();
}

interface Planet {
  name: string;
  /** `[1:14:12]`, as the header shows it. */
  position: string;
  /** Metal, crystal, deuterium. */
  resources: number[];
}

interface Player {
  name: string;
  password: string;
  /** What the player had before the upgrade; null for a player whose page shows no planet (on vacation). */
  planet: Planet | null;
}

/** The player of docker/upgrade.sh and the seeded players. */
function players(): Player[] {
  const admin: Player = {
    name: process.env.UPGRADE_NAME ?? 'upgrade',
    password: process.env.UPGRADE_PASSWORD ?? 'upgrade-test-passphrase',
    planet: JSON.parse(readFileSync(BEFORE, 'utf8')) as Planet,
  };
  if (!existsSync(VOLUME)) return [admin];
  const seeded = JSON.parse(readFileSync(VOLUME, 'utf8')) as {
    players: Player[];
  };
  return [admin, ...seeded.players];
}

/** The numbers of the resource bar as shown ("1.234" is 1234): metal, crystal, deuterium. */
async function shownResources(page: Page): Promise<number[]> {
  const cells = await page.locator('#resbar .res .v').allTextContents();
  return cells.slice(0, 3).map((text) => Number(text.replace(/\./g, '')));
}

/** The planet the player had before the upgrade is the one on the screen, and nothing of its stock is lost. */
async function expectPlanetKept(page: Page, before: Planet): Promise<void> {
  await expect(page.locator('#pinfo')).toContainText(before.name);
  await expect(page.locator('#pinfo')).toContainText(before.position);
  // Production runs between the registration and now, so the stock may be higher, not lower.
  const shown = await shownResources(page);
  expect(shown).toHaveLength(3);
  shown.forEach((value, index) =>
    expect(value, `resource ${index} after the upgrade`).toBeGreaterThanOrEqual(
      before.resources[index] ?? 0,
    ),
  );
}

async function opensEveryView(page: Page, player: Player): Promise<void> {
  const problems: string[] = [];
  await signIn(page, player);
  // The page asks the server who is signed in before the sign-in, and gets a 401: only what comes after counts.
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page: ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 500)
      problems.push(`${response.status()} ${response.url()}`);
  });
  if (player.planet) await expectPlanetKept(page, player.planet);
  if (!player.planet) {
    // A player on vacation sees one locked page and no menu.
    await expect(page.locator('#view h2').first()).toBeVisible();
    await expect(page.locator('.toast.err')).toHaveCount(0);
    if (SHOTS)
      await page.screenshot({
        path: `${SHOTS}/${player.name}/locked.png`,
        fullPage: true,
      });
    expect(problems).toEqual([]);
    return;
  }
  const entries = page.locator('#menu [data-v]');
  await expect(entries.first()).toBeVisible();
  const views = await entries.evaluateAll((links) =>
    links.map((link) => (link as HTMLElement).dataset.v ?? ''),
  );
  expect(views, 'the menu lists the views').toContain('overview');
  for (const view of views) {
    await page.click(`#menu [data-v=${view}]`);
    await expect(page.locator('#menu a.on')).toHaveAttribute('data-v', view);
    await page.waitForLoadState('networkidle');
    await expect(
      page.locator('.toast.err'),
      `an error toast in ${view}`,
    ).toHaveCount(0);
    await expect(page.locator('#view'), `${view} is empty`).not.toBeEmpty();
    if (SHOTS)
      await page.screenshot({
        path: `${SHOTS}/${player.name}/${view}.png`,
        fullPage: true,
      });
  }
  expect(problems).toEqual([]);
}

for (const player of players())
  test(`every view opens for ${player.name} on the upgraded volume without an error`, async ({
    page,
  }) => {
    await opensEveryView(page, player);
  });
