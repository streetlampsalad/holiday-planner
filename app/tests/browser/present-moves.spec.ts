// Movement while presenting (specs/0009, SHOW-19). The other presentation tests ask for reduced motion
// or wait for a movement to end; these watch it.
import type { Page } from '@playwright/test';
import { JPEG } from '../fixtures.ts';
import { expect, fixture, test, type TestApp } from './fixtures.ts';

// As in present.spec.ts: a presentation needs no WebGL, and software graphics make it very slow.
test.use({ launchOptions: { args: [] } });

const ACTIVITY = 'Hallstatt day trip';
const settled = (page: Page) => expect(page.locator('.hp-story.is-moving')).toHaveCount(0);
const next = (page: Page) => page.keyboard.press('ArrowRight');
const back = (page: Page) => page.keyboard.press('ArrowLeft');

/** Europe, with a photo of Salzburg and one of something to do there. */
async function withPhotos(app: TestApp) {
  const trip = fixture('europe-2026.json');
  const salzburg = trip.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg');
  salzburg.activities = [{ name: ACTIVITY, days: 1 }];
  const id = await app.load(trip);
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: JPEG });
  await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: ACTIVITY, mime: 'image/jpeg', data_base64: JPEG });
  return id;
}

/** Presents the trip and goes on until Salzburg's title is up. */
async function toSalzburg(page: Page, app: TestApp, id: string) {
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const title = page.locator('.hp-story:not(.is-before) h1');
  await expect(title).toHaveText('Europe 2026');
  // A press during a movement ends it, so pressing on is enough.
  for (let i = 0; i < 80 && (await title.textContent()) !== 'Salzburg'; i += 1) await next(page);
  await expect(title).toHaveText('Salzburg');
  await settled(page);
}

const parts = (page: Page) => ({
  title: page.locator('.hp-story:not(.is-before) h1'),
  travel: page.getByText('Train from Krakow to Salzburg'),
  place: page.locator('.hp-photo img[alt="Salzburg"]'),
  activity: page.locator(`.hp-photo img[alt="${ACTIVITY}"]`),
});

/** What runs past its box or is too small to read on the screen now showing (SHOW-6, SHOW-18). */
const problems = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  for (const box of document.querySelectorAll('.hp-story:not(.is-before), .hp-story:not(.is-before) .hp-story__screen, .hp-story:not(.is-before) .hp-story__words, .hp-story:not(.is-before) .hp-board, .hp-story:not(.is-before) .hp-collage')) {
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) found.push(`${box.className} does not fit`);
  }
  for (const text of document.querySelectorAll('.hp-story:not(.is-before) h1, .hp-story:not(.is-before) h2, .hp-story:not(.is-before) p, .hp-story:not(.is-before) li, .hp-story:not(.is-before) strong')) {
    if (parseFloat(getComputedStyle(text).fontSize) < window.innerHeight / 36 - 0.5) found.push(`too small: ${text.textContent}`);
  }
  return found;
});

test('SHOW-19: a stop comes up with all its words, its leg draws, and one press brings its collage', async ({ page, app }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await toSalzburg(page, app, await withPhotos(app));
  const { title, travel, place, activity } = parts(page);
  const shown = async () => [await travel.isVisible(), await place.isVisible(), await activity.isVisible()];
  await expect(title).toBeVisible();
  expect(await shown()).toEqual([true, false, false]);
  await expect(page.getByText(ACTIVITY).first()).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await next(page);
  await settled(page);
  await expect(title).toHaveText('Salzburg');
  expect(await shown()).toEqual([true, true, true]);
  expect(await problems(page)).toEqual([]);
  await expect(page.locator('.hp-photo strong')).toHaveText(ACTIVITY);
  await back(page);
  expect(await shown()).toEqual([true, false, false]);
  // On past the last step is the next stop, and back from there is Salzburg as it ended.
  await next(page);
  await settled(page);
  await next(page);
  await expect(title).toHaveText('Cinque Terre');
  // The leg there draws with nothing pressed.
  await expect.poll(() => page.locator('.hp-story:not(.is-before) .hp-story__pen').count()).toBeGreaterThan(0);
  await settled(page);
  await expect(page.locator('.hp-story__pen')).toHaveCount(0);
  await back(page);
  await expect(title).toHaveText('Salzburg');
  await expect(activity).toBeVisible();
});

test('SHOW-19: movements last no more than 2 seconds, and next during one goes to its end', async ({ page, app }) => {
  await toSalzburg(page, app, await withPhotos(app));
  const { title, place } = parts(page);
  const ends = () => page.evaluate(() => document.getAnimations().map((a) => a.effect!.getComputedTiming().endTime as number));
  await next(page);
  const collage = await ends();
  expect(collage.length).toBeGreaterThan(0);
  expect(Math.max(...collage)).toBeLessThanOrEqual(2000);
  await settled(page);
  await next(page);
  await expect(title).toHaveText('Cinque Terre');
  await expect.poll(() => page.locator('.hp-story:not(.is-before) .hp-story__pen').count()).toBeGreaterThan(0);
  expect(Math.max(...await ends())).toBeLessThanOrEqual(2000);
  // The press lands while the leg is still being drawn.
  await next(page);
  await expect(page.locator('.hp-story.is-moving')).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(title).toHaveText('Cinque Terre');
  await expect(place).toHaveCount(0);
});

test('SHOW-19: with reduced motion, each press shows its step complete at once', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toSalzburg(page, app, await withPhotos(app));
  const { travel, place, activity } = parts(page);
  await expect(travel).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await next(page);
  for (const part of [place, activity]) await expect(part).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

/** Europe, with a photo of Salzburg and `count` things to do there with photos, the last a highlight. */
async function withCollage(app: TestApp, count: number) {
  const trip = fixture('europe-2026.json');
  const salzburg = trip.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg');
  const names = Array.from({ length: count }, (_, i) => `Thing to see ${i + 1}`);
  salzburg.activities = names.map((name, i) => ({ name, days: 0.5, ...(i === count - 1 ? { highlight: true } : {}) }));
  const id = await app.load(trip);
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: JPEG });
  for (const activity of names) await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity, mime: 'image/jpeg', data_base64: JPEG });
  return id;
}

test('SHOW-24: one press fills the screen with the place and what is there, the highlight next after the place', async ({ page, app }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await toSalzburg(page, app, await withCollage(app, 2));
  const tiles = page.locator('.hp-board .hp-photo');
  await expect(tiles.first()).toBeHidden();
  await next(page);
  await settled(page);
  await expect(tiles).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) await expect(tiles.nth(i)).toBeVisible();
  await expect(tiles.locator('img').first()).toHaveAttribute('alt', 'Salzburg');
  await expect(tiles.locator('strong')).toHaveText(['Thing to see 2', 'Thing to see 1']);
  const [placeArea, ...others] = await tiles.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().width * e.getBoundingClientRect().height));
  for (const other of others) expect(placeArea).toBeGreaterThan(other);
  // On from the collage is the highlight's own screen.
  await next(page);
  await expect(page.locator('.hp-story:not(.is-before) .hp-story__screen[data-screen="highlight"]')).toBeVisible();
  await expect(page.locator('.hp-board')).toHaveCount(0);
});

test('SHOW-24: with 12 photos, 9 are shown and the rest are counted, at TV and phone sizes', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // A full-screen window cannot be resized, and SHOW-11 has its own test.
  await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await toSalzburg(page, app, await withCollage(app, 11));
  await next(page);
  await expect(page.locator('.hp-board .hp-photo')).toHaveCount(9);
  await expect(page.locator('.hp-board')).toContainText('and 3 more');
  for (const [width, height] of [[1920, 1080], [1280, 720], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.hp-story:not(.is-before) h1')).toHaveText('Salzburg');
    // A resized screen is drawn again a moment later, at the same step.
    await expect(page.locator('.hp-board .hp-photo').first()).toBeVisible();
    await expect.poll(() => problems(page), `${width}x${height}`).toEqual([]);
    const outside = await page.locator('.hp-board .hp-photo').evaluateAll((all) => all.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1 || r.width < 1 || r.height < 1;
    }).length);
    expect(outside).toBe(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/collage-${width}.png` });
  }
});

/** Presents up to Salzburg with its photos held back, and says how to let them through. */
async function intoSalzburgWithSlowPhotos(page: Page, app: TestApp) {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/api\/photos\/[^/]+\/salzburg/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${app.url}/#/trip/${await withPhotos(app)}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const title = page.locator('.hp-story:not(.is-before) h1');
  await expect(title).toHaveText('Europe 2026');
  // A press during a movement ends it, so pressing on is enough.
  for (let i = 0; i < 80 && (await title.textContent()) !== 'Salzburg'; i += 1) await next(page);
  await expect(title).toHaveText('Salzburg');
  return release;
}
const coming = (page: Page) => page.locator('.hp-story.is-coming');
const before = (page: Page) => page.locator('.hp-story.is-before');

test('SHOW-19: the screen before stays in view until the new screen has its photos', async ({ page, app }) => {
  const release = await intoSalzburgWithSlowPhotos(page, app);
  await expect(coming(page)).toHaveCSS('opacity', '0');
  await expect(before(page)).toBeVisible();
  release();
  await expect(coming(page)).toHaveCount(0, { timeout: 1000 });
  await expect(page.locator('.hp-story.is-over')).toHaveCount(1);
  await expect(before(page)).toHaveCount(0);
  await expect(page.locator('.hp-story')).toHaveCount(1);
});

test('SHOW-19: photos that do not come hold the new screen back for 2 seconds only', async ({ page, app }) => {
  const release = await intoSalzburgWithSlowPhotos(page, app);
  const from = Date.now();
  await expect(coming(page)).toHaveCount(1);
  await expect(coming(page)).toHaveCount(0, { timeout: 4000 });
  expect(Date.now() - from).toBeGreaterThan(1200);
  await expect(before(page)).toHaveCount(0);
  release();
});
