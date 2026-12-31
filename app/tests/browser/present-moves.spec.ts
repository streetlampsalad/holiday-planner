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
  const title = page.locator('.hp-story h1');
  await expect(title).toHaveText('Europe 2026');
  for (let i = 0; i < 40 && (await title.textContent()) !== 'Salzburg'; i += 1) {
    await settled(page);
    await next(page);
  }
  await expect(title).toHaveText('Salzburg');
  await settled(page);
}

const parts = (page: Page) => ({
  title: page.locator('.hp-story h1'),
  travel: page.getByText('Train from Krakow to Salzburg'),
  place: page.locator('.hp-photo img[alt="Salzburg"]'),
  activity: page.locator(`.hp-photo img[alt="${ACTIVITY}"]`),
});

/** What runs past its box or is too small to read on the screen now showing (SHOW-6, SHOW-18). */
const problems = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  for (const box of document.querySelectorAll('.hp-story, .hp-story__screen, .hp-story__words')) {
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) found.push(`${box.className} does not fit`);
  }
  for (const text of document.querySelectorAll('.hp-story h1, .hp-story p, .hp-story li, .hp-story figcaption, .hp-story figcaption strong')) {
    if (parseFloat(getComputedStyle(text).fontSize) < window.innerHeight / 36 - 0.5) found.push(`too small: ${text.textContent}`);
  }
  return found;
});

test('SHOW-19: a stop shows its title, then how to get there, then each photo, and back returns', async ({ page, app }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await toSalzburg(page, app, await withPhotos(app));
  const { title, travel, place, activity } = parts(page);
  const shown = async () => [await travel.isVisible(), await place.isVisible(), await activity.isVisible()];
  await expect(title).toBeVisible();
  expect(await shown()).toEqual([false, false, false]);
  await expect(page.locator('.hp-story__visual g[data-leg][data-step]').first()).toBeHidden();
  for (const expected of [[true, false, false], [true, true, false], [true, true, true]]) {
    await next(page);
    await settled(page);
    await expect(title).toHaveText('Salzburg');
    expect(await shown()).toEqual(expected);
    expect(await problems(page)).toEqual([]);
  }
  await expect(page.locator('.hp-story li.is-now')).toContainText(ACTIVITY);
  await expect(page.locator('.hp-photo figcaption strong')).toHaveText(ACTIVITY);
  await back(page);
  expect(await shown()).toEqual([true, true, false]);
  // On past the last step is the next stop's title, and back from there is Salzburg as it ended.
  await next(page);
  await settled(page);
  await next(page);
  await expect(title).toHaveText('Cinque Terre');
  await back(page);
  await expect(title).toHaveText('Salzburg');
  await expect(activity).toBeVisible();
});

test('SHOW-19: movements last no more than 2 seconds, and next during one goes to its end', async ({ page, app }) => {
  await toSalzburg(page, app, await withPhotos(app));
  const { travel, place } = parts(page);
  await next(page);
  const ends = await page.evaluate(() => document.getAnimations().map((a) => a.effect!.getComputedTiming().endTime as number));
  expect(ends.length).toBeGreaterThan(0);
  expect(Math.max(...ends)).toBeLessThanOrEqual(2000);
  // The second press lands while the first is still moving.
  await next(page);
  await expect(page.locator('.hp-story.is-moving')).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(travel).toBeVisible();
  await expect(place).toBeHidden();
  await next(page);
  await expect(place).toBeVisible();
});

test('SHOW-19: with reduced motion, each press shows its step complete at once', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toSalzburg(page, app, await withPhotos(app));
  const { travel, place, activity } = parts(page);
  for (const part of [travel, place, activity]) {
    await next(page);
    await expect(part).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  }
});
