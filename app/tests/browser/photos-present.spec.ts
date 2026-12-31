// Photos while presenting (specs/0009, SHOW-5). In a file of their own, because the browser is started
// per file and these need it without the software graphics the plan's map needs.
import type { Page } from '@playwright/test';
import { JPEG } from '../fixtures.ts';
import { expect, photoStandIn, test } from './fixtures.ts';

// As in present.spec.ts: a presentation needs no WebGL, and drawing it with software graphics is so
// slow in Docker that these tests time out.
test.use({ launchOptions: { args: [] }, photoSource: async ({}, use) => use(photoStandIn()) }); // eslint-disable-line no-empty-pattern

/** Presents the trip and goes on to Salzburg's screen. */
async function presentSalzburg(page: Page, url: string, id: string) {
  await page.goto(`${url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const here = page.locator('.hp-story [data-screen="stop"]').filter({ has: page.getByRole('heading', { name: 'Salzburg' }) });
  for (let i = 0; i < 60 && !(await here.isVisible()); i += 1) await page.keyboard.press('ArrowRight');
  await expect(here).toBeVisible();
  return here;
}

test('SHOW-5: a photo from a file is on the place\'s screen with no internet, and after export and import', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: JPEG });
  const copy = (await app.post('trip.create', { data: await app.get(`/api/trips/${id}/export`) })).trip as string;
  await page.route((url) => url.origin !== new URL(app.url).origin, (route) => route.abort());
  for (const trip of [id, copy]) {
    const image = (await presentSalzburg(page, app.url, trip)).locator('.hp-photo img');
    await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await page.goto('about:blank');
  }
});

test('SHOW-5: a photo from a Commons page is shown with its author and licence, and a place without one shows the map', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const without = await presentSalzburg(page, app.url, id);
  await expect(without.locator('.hp-photo')).toHaveCount(0);
  await expect(without.locator('.hp-story__visual svg')).toBeVisible();
  await page.goto('about:blank');
  await app.post('place.set_photo', { trip: id, place: 'salzburg', link: 'https://commons.wikimedia.org/wiki/File:Castle_1.jpg' });
  await expect((await presentSalzburg(page, app.url, id)).locator('.hp-photo figcaption')).toHaveText('Photo: Ann Example, CC BY 4.0, Wikimedia Commons');
});
