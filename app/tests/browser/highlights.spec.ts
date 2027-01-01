/* eslint-disable @typescript-eslint/no-explicit-any */
// Highlights, marked in the plan and shown off when presenting (specs/0008 LIST-10, 0009 SHOW-21 and SHOW-22).
import type { Page } from '@playwright/test';
import { picture } from '../fixtures.ts';
import { expect, fixture, test, type TestApp } from './fixtures.ts';

test.use({ launchOptions: { args: [] } });

const screen = (page: Page, name: string) => page.locator(`.hp-story:not(.is-before) [data-screen="${name}"]`);
const next = (page: Page) => page.keyboard.press('ArrowRight');

/** Europe 2026 with made-up highlights in Salzburg and a highlight journey to it. */
function marked(more = 0) {
  const trip = fixture('europe-2026.json');
  const version = trip.options[0].versions[1];
  const at = version.stops.findIndex((s: any) => s.place === 'salzburg');
  version.stops[at].activities = [
    { name: 'Old town walk', days: 0.5 },
    { name: 'The Sound of Music tour of the lakes and the mountains by coach', days: 1, day: 2, highlight: true },
    ...Array.from({ length: more }, (_, i) => ({ name: `Made-up sight number ${i + 1}`, days: 0, highlight: true })),
  ];
  version.legs[at].highlight = 'Night train over the mountains';
  return trip;
}

async function load(app: TestApp, more = 0) {
  const id = await app.load(marked(more));
  await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: 'The Sound of Music tour of the lakes and the mountains by coach', mime: 'image/jpeg', data_base64: picture('Lakes'), credit: 'Photo: Ann Example, CC BY 4.0' });
  return id;
}

async function present(page: Page, app: TestApp, id: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // A full-screen window cannot be resized, and SHOW-11 has its own test.
  await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(screen(page, 'cover')).toBeVisible();
}
async function goTo(page: Page, ready: () => Promise<boolean>) {
  for (let i = 0; i < 60 && !(await ready()); i += 1) await next(page);
}

/** What is cut off, too small to read, or a photo that does not cover its screen. */
const problems = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const stage = document.querySelector('.present__stage')!.getBoundingClientRect();
  for (const box of document.querySelectorAll('.hp-story:not(.is-before), .hp-story:not(.is-before) .hp-story__screen, .hp-story:not(.is-before) .hp-highlights li')) {
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) found.push(`${box.className} does not fit`);
  }
  for (const text of document.querySelectorAll('.hp-story:not(.is-before) h1, .hp-story:not(.is-before) p, .hp-story:not(.is-before) strong, .hp-story:not(.is-before) .hp-highlights span')) {
    const r = text.getBoundingClientRect();
    if (r.width && (r.right > stage.right + 1 || r.bottom > stage.bottom + 1 || r.left < stage.left - 1 || r.top < stage.top - 1)) found.push(`cut off: ${text.textContent}`);
    // A phone held sideways is mirrored, so couch sizes are judged at TV sizes (SHOW-18).
    if (window.innerHeight >= 720 && parseFloat(getComputedStyle(text).fontSize) < window.innerHeight / 36 - 0.5) found.push(`too small: ${text.textContent}`);
  }
  const photo = document.querySelector('.hp-highlight > .hp-highlight__photo');
  if (photo) {
    const r = photo.getBoundingClientRect();
    const progress = document.querySelector('.hp-story:not(.is-before) .hp-progress')!.getBoundingClientRect();
    if (r.left > stage.left + 1 || r.right < stage.right - 1 || r.top > stage.top + 1 || progress.top - r.bottom > progress.height * 6) found.push(`the photo does not fill the screen: ${r.left} ${r.top} ${r.right} ${r.bottom}`);
  }
  return found;
});

test('SHOW-21: each highlight fills a screen of its own, readable at TV and phone sizes', async ({ page, app }) => {
  await present(page, app, await load(app));
  await goTo(page, () => screen(page, 'highlight').isVisible());
  const journey = screen(page, 'highlight');
  await expect(journey.getByRole('heading')).toHaveText('Night train over the mountains');
  await expect(journey).toContainText('Train from Krakow to Salzburg');
  await expect(journey).toContainText('18 May 2026');
  await next(page);
  // The stop: the highlight first and starred, and its photo in the collage too (SHOW-24).
  const stop = screen(page, 'stop');
  await expect(stop.locator('li.is-highlight')).toContainText('The Sound of Music tour');
  await next(page);
  await expect(stop.locator('li.is-highlight .hp-icon--star-filled')).toBeVisible();
  await next(page);
  await expect(page.locator('.hp-board .hp-photo img[alt^="The Sound"]')).toBeVisible();
  await expect(page.locator('.hp-board .hp-photo strong .hp-icon--star-filled')).toBeVisible();
  await goTo(page, () => screen(page, 'highlight').isVisible());
  const tour = screen(page, 'highlight');
  await expect(tour).toContainText('Highlight');
  await expect(tour).toContainText('Salzburg');
  await expect(tour).toContainText('19 May 2026');
  await expect(tour).not.toContainText('Ann Example');
  for (const [width, height] of [[1920, 1080], [1280, 720], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(tour.locator('.hp-highlight__photo')).toBeVisible();
    // A resized screen is drawn again a moment later, so these wait for it.
    await expect.poll(() => problems(page), `${width}x${height}`).toEqual([]);
    // The card leaves the photo to be seen.
    if (width > 1000) {
      const share = async () => {
        const card = await tour.locator('.hp-highlight__card').boundingBox();
        return card ? (card.width * card.height) / (width * height) : 1;
      };
      await expect.poll(share, `${width}x${height}`).toBeLessThanOrEqual(0.25);
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/highlight-${width}.png` });
  }
});

test('SHOW-22: the screen of all the highlights fits with more than eight of them', async ({ page, app }) => {
  await present(page, app, await load(app, 7));
  await goTo(page, () => screen(page, 'highlights').isVisible());
  const all = screen(page, 'highlights');
  await expect(all.locator('li')).toHaveCount(8);
  await expect(all).toContainText('and 1 more');
  for (const [width, height] of [[1920, 1080], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await expect(all.getByRole('heading')).toBeVisible();
    // A resized screen is drawn again a moment later, so these wait for it.
    await expect.poll(() => problems(page), `${width}x${height}`).toEqual([]);
    const covered = () => all.locator('li').evaluateAll((tiles) => tiles.reduce((sum, t) => sum + t.getBoundingClientRect().width * t.getBoundingClientRect().height, 0));
    await expect.poll(async () => (await covered()) / (width * height), `${width}x${height}`).toBeGreaterThanOrEqual(0.7);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/highlights-${width}.png` });
  }
});

test.describe('with home network sharing on', () => {
  test.use({ presentBind: '192.168.1.9' });

  test('SHOW-21: a highlight is reacted to from another device, apart from its stop', async ({ page, app, context }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await load(app);
    await app.post('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'place', id: 'salzburg' }, reaction: 'unsure' });
    const { code } = (await app.get('/api/present')) as { code: string };
    const phone = await context.newPage();
    await phone.emulateMedia({ reducedMotion: 'reduce' });
    await phone.goto(`${app.presenting}/?code=${code}#${id}.A.2`);
    await phone.getByRole('button', { name: 'Present on this screen' }).click();
    await expect(screen(phone, 'cover')).toBeVisible();
    await goTo(phone, () => phone.getByRole('heading', { name: /Sound of Music/ }).isVisible());
    await phone.getByRole('button', { name: 'React', exact: true }).click();
    await phone.getByRole('button', { name: 'Traveller B' }).click();
    await phone.getByRole('button', { name: 'Love it' }).click();
    await expect(phone.getByRole('status')).toHaveText('Saved for Traveller B');
    const { feedback } = await app.get(`/api/trips/${id}`);
    expect(feedback).toMatchObject([
      { on: { kind: 'place', id: 'salzburg' }, reaction: 'unsure' },
      { on: { kind: 'highlight', id: 'salzburg:The Sound of Music tour of the lakes and the mountains by coach' }, reaction: 'love' },
    ]);
    // In the plan it is under its stop, by name.
    await page.goto(`${app.url}/#/plan/${id}/A`);
    await expect(page.getByRole('list', { name: 'Feedback' })).toContainText('The Sound of Music tour of the lakes and the mountains by coach: Love it');
  });
});

test('LIST-10: an activity and a journey are marked and unmarked by hand', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const salzburg = async () => (await app.get(`/api/trips/${id}`)).options[0].plan.stops.find((s: any) => s.name === 'Salzburg');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await page.getByRole('listitem', { name: /, Salzburg$/ }).getByRole('button', { name: /^Salzburg/ }).click();
  await page.getByRole('textbox', { name: 'New activity at Salzburg' }).fill('Fortress');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const star = page.getByRole('button', { name: 'Highlight Fortress' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  expect((await salzburg()).days.list[0].highlight).toBe(true);
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');

  const leg = page.getByRole('listitem', { name: /to Salzburg$/ });
  await leg.getByRole('button', { name: /to Salzburg/ }).click();
  await leg.getByRole('button', { name: 'Make this journey a highlight' }).click();
  await page.getByRole('textbox', { name: 'What to call the journey' }).fill('Night train');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(leg.locator('.leg-highlight')).toContainText('Night train');
  await leg.getByRole('button', { name: 'Not a highlight' }).click();
  await expect(leg.locator('.leg-highlight')).toHaveCount(0);
});
