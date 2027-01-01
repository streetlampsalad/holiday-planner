// Photos while presenting (specs/0009, SHOW-5). In a file of their own, because the browser is started
// per file and these need it without the software graphics the plan's map needs.
import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { JPEG } from '../fixtures.ts';
import { expect, photoStandIn, test } from './fixtures.ts';

// As in present.spec.ts: a presentation needs no WebGL, and drawing it with software graphics is so
// slow in Docker that these tests time out.
test.use({ launchOptions: { args: [] }, photoSource: async ({}, use) => use(photoStandIn()) }); // eslint-disable-line no-empty-pattern

/** Presents the trip and goes on to Salzburg's screen. */
async function presentSalzburg(page: Page, url: string, id: string) {
  // Without movement, so that each press is a step.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const here = page.locator('.hp-story:not(.is-before) [data-screen="stop"]').filter({ has: page.getByRole('heading', { name: 'Salzburg' }) });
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
    await presentSalzburg(page, app.url, trip);
    const image = page.locator('.hp-board .hp-photo img');
    await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await page.goto('about:blank');
  }
});

test('SHOW-5: a photo from a Commons page is shown without its credit, and a place without one shows the map', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const without = await presentSalzburg(page, app.url, id);
  await expect(page.locator('.hp-photo')).toHaveCount(0);
  await expect(without.locator('.hp-story__visual svg')).toBeVisible();
  await page.goto('about:blank');
  await app.post('place.set_photo', { trip: id, place: 'salzburg', link: 'https://commons.wikimedia.org/wiki/File:Castle_1.jpg' });
  await presentSalzburg(page, app.url, id);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.hp-board .hp-photo img')).toBeVisible();
  await expect(page.locator('.hp-story:not(.is-before)')).not.toContainText('Ann Example');
  // It is kept all the same.
  const trip = await app.get(`/api/trips/${id}/export`);
  expect(JSON.stringify(trip)).toContain('Photo: Ann Example, CC BY 4.0, Wikimedia Commons');
});

test('SHOW-20: a 1280 by 720 screen asks for no copy of a photo wider than 1920', async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const id = await app.load('europe-2026.json');
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: JPEG });
  const asked: number[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/api/photos/')) asked.push(Number(url.searchParams.get('w')));
  });
  await presentSalzburg(page, app.url, id);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  for (const width of asked) {
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(1920);
  }
});

test.describe('on a 4K screen', () => {
  // 1920 by 1080 with two pixels each way for every one.
  test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });

  test('SHOW-15: the map is a vector drawing, and a photo has a source pixel for every pixel it covers', async ({ page, app }) => {
    const id = await app.load('europe-2026.json');
    const large = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=3840x2560', '-frames:v', '1', '-f', 'mjpeg', '-']);
    await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: large.toString('base64') });
    const salzburg = await presentSalzburg(page, app.url, id);
    const map = salzburg.locator('.hp-story__visual > svg');
    await expect(map).toBeVisible();
    await expect(page.locator('.hp-story:not(.is-before) canvas, .hp-story:not(.is-before) svg image')).toHaveCount(0);

    const image = page.locator('.hp-board .hp-photo img');
    for (let i = 0; i < 4 && !(await image.isVisible()); i += 1) await page.keyboard.press('ArrowRight');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    const drawn = await image.evaluate((i: HTMLImageElement) => ({ ratio: window.devicePixelRatio, width: i.getBoundingClientRect().width, height: i.getBoundingClientRect().height, sourceWidth: i.naturalWidth, sourceHeight: i.naturalHeight }));
    expect(drawn.ratio).toBe(2);
    // A photo that fills most of the screen's half, so that the check means something.
    expect(drawn.width).toBeGreaterThan(700);
    expect(drawn.sourceWidth).toBeGreaterThanOrEqual(drawn.width * drawn.ratio);
    expect(drawn.sourceHeight).toBeGreaterThanOrEqual(drawn.height * drawn.ratio);
  });
});
