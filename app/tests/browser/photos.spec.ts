/* eslint-disable @typescript-eslint/no-explicit-any */
// Photos in the plan (specs/0014), with a stand-in for Wikimedia.
import type { Page } from '@playwright/test';
import { JPEG } from '../fixtures.ts';
import { expect, photoStandIn, test } from './fixtures.ts';

test.use({ photoSource: async ({}, use) => use(photoStandIn()) }); // eslint-disable-line no-empty-pattern

/** The pictures inside something that have really been drawn. */
const drawn = (page: Page, inside: string) => page.locator(`${inside} img`).evaluateAll((all) => (all as HTMLImageElement[]).filter((i) => i.complete && i.naturalWidth > 0).map((i) => new URL(i.src).pathname));
const stop = (page: Page, name: string) => page.getByRole('listitem', { name: new RegExp(`^Stop \\d+, ${name}$`) });
const open = async (page: Page, name: string) => stop(page, name).getByRole('button', { name: new RegExp(`^${name}`) }).click();
const row = (page: Page, name: string) => page.locator('.hp-activity', { hasText: name });

async function add(page: Page, at: string, name: string) {
  await page.getByLabel(`New activity at ${at}`).fill(name);
  await page.getByLabel(`New activity at ${at}`).press('Enter');
  await expect(row(page, name)).toBeVisible();
}

test('PIC-1: the plan shows a photo of each place and activity, and a placeholder of the same size', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.locator('.hp-stop .hp-thumb img')).toHaveCount(0);
  // The stand-in's articles have no position, so places are chosen here by hand.
  await app.post('place.set_photo', { trip: id, place: 'salzburg', search: 'Salzburg' });
  await open(page, 'Salzburg');
  await add(page, 'Salzburg', 'Hohensalzburg');
  await add(page, 'Salzburg', 'Rest day');
  await expect.poll(() => drawn(page, '.hp-activity')).toHaveLength(1);
  await expect.poll(() => drawn(page, '.hp-banner')).toHaveLength(1);
  await expect.poll(() => drawn(page, '.hp-stop')).toHaveLength(1);
  expect((await drawn(page, '.hp-activity'))[0]).toMatch(/^\/api\/images\//);
  const [photo, placeholder] = await Promise.all(['Hohensalzburg', 'Rest day'].map(async (n) => (await row(page, n).locator('.hp-thumb').boundingBox())!));
  expect([photo.width, photo.height, photo.x]).toEqual([placeholder.width, placeholder.height, placeholder.x]);

  // Saved, the version shows them too, and so does the presentation.
  const { options } = await app.get(`/api/trips/${id}`);
  await app.post('draft.save', { trip: id, option: 'A', revision: options[0].revision, kind: 'iteration' });
  await page.goto(`${app.url}/#/view/${id}.A.3`);
  await open(page, 'Salzburg');
  await expect.poll(() => drawn(page, '.hp-activity')).toHaveLength(1);
  const story = await app.get(`/api/versions/${id}.A.3/story`);
  expect(story.stops.find((s: any) => s.place === 'salzburg').photo.credit).toBe('Photo: Ann Example, CC BY 4.0, Wikimedia Commons');
});

test('PIC-2: a photo appears by itself, even when the source was away at first', async ({ page, app, photoSource }) => {
  photoSource!.up = false;
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await open(page, 'Florence');
  await add(page, 'Florence', 'Uffizi');
  await expect(row(page, 'Uffizi').locator('.hp-thumb .hp-icon')).toBeVisible();
  photoSource!.up = true;
  await expect.poll(() => drawn(page, '.hp-activity')).toHaveLength(1);
  const [option] = (await app.get(`/api/trips/${id}`)).options;
  expect(option.changes.map((c: any) => c.summary)).toEqual(['Added Uffizi at Florence']);
});

test('PIC-4: a photo can be picked from a search, taken from a file, and removed for good', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await open(page, 'Salzburg');
  await add(page, 'Salzburg', 'Hohensalzburg');
  await page.getByRole('button', { name: 'Photo of Hohensalzburg' }).click();
  const dialog = page.getByRole('dialog');
  // The credit is kept with the photo and not written here (SHOW-5).
  await expect(dialog.getByRole('img', { name: 'The photo of Hohensalzburg' })).toBeVisible();
  await expect(dialog).not.toContainText('Ann Example');
  await expect(dialog.getByRole('link')).toHaveCount(0);
  const [first] = await drawn(page, '.hp-activity');
  await dialog.getByRole('textbox').fill('Castle at night');
  await dialog.getByRole('button', { name: 'Search' }).click();
  await dialog.getByRole('button', { name: 'Use Castle at night 2' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await drawn(page, '.hp-activity'))[0]).not.toBe(first);
  const [picked] = await drawn(page, '.hp-activity');

  await page.getByRole('button', { name: 'Photo of Hohensalzburg' }).click();
  await dialog.getByRole('textbox').fill('https://example.com/castle.jpg');
  await dialog.getByRole('button', { name: 'Search' }).click();
  await expect(dialog.getByRole('alert')).toContainText('not a Wikimedia Commons file page');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'us.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(JPEG, 'base64') });
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await drawn(page, '.hp-activity'))[0]).not.toBe(picked);

  await page.getByRole('button', { name: 'Photo of Hohensalzburg' }).click();
  await dialog.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByRole('button', { name: 'Add a photo of Hohensalzburg' })).toBeVisible();
  // Something else being added starts a new look, which leaves the removed one alone.
  await add(page, 'Salzburg', 'Mirabell');
  await expect(page.getByRole('button', { name: 'Photo of Mirabell', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a photo of Hohensalzburg' })).toBeVisible();
});

test('PIC-12: the dialog searches for the first thing in a name, and each other one is a button', async ({ page, app, photoSource }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await open(page, 'Salzburg');
  await add(page, 'Salzburg', 'CN Tower, downtown and waterfront');
  await add(page, 'Salzburg', 'Mirabell');
  await app.post('activity.remove_photo', { trip: id, place: 'salzburg', activity: 'CN Tower, downtown and waterfront' });
  await page.getByRole('button', { name: 'Add a photo of CN Tower, downtown and waterfront' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toHaveValue('CN Tower');
  await expect(dialog.getByRole('button', { name: 'Use CN Tower 1' })).toBeVisible();
  await dialog.getByRole('button', { name: 'waterfront Salzburg', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Use waterfront Salzburg 1' })).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('waterfront Salzburg');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // One that has a photo waits to be asked.
  await expect(page.getByRole('button', { name: 'Photo of Mirabell', exact: true })).toBeVisible();
  const before = photoSource!.asked.filter((words) => words === 'Mirabell Salzburg').length;
  await page.getByRole('button', { name: 'Photo of Mirabell', exact: true }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Mirabell Salzburg');
  await page.waitForTimeout(300);
  await expect(dialog.getByRole('list', { name: 'Photos found' })).toHaveCount(0);
  expect(photoSource!.asked.filter((words) => words === 'Mirabell Salzburg')).toHaveLength(before);
});
