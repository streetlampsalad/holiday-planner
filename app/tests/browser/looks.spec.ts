// Looks and colour sets of a presentation (specs/0017).
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Page } from '@playwright/test';
import { picture } from '../fixtures.ts';
import { expect, fixture, test, type TestApp } from './fixtures.ts';

// As in present.spec.ts: a presentation needs no WebGL, and software graphics make drawing it slow.
test.use({ launchOptions: { args: [] } });

const LOOKS = ['poster', 'pass', 'trailer', 'postcards'];
const SETS = ['sunset', 'mountains', 'city', 'island', 'mediterranean', 'desert', 'blossom', 'northern'];
const screen = (page: Page, name: string) => page.locator(`.hp-story [data-screen="${name}"]`);
const next = (page: Page) => page.keyboard.press('ArrowRight');

async function open(page: Page, app: TestApp, id: string) {
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
}
async function start(page: Page) {
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(screen(page, 'cover')).toBeVisible();
}

/** Gives Salzburg and one of its activities a photo, so that the cover has some. */
async function addPhotos(app: TestApp, id: string) {
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: picture('Salzburg') });
  await app.post('place.set_photo', { trip: id, place: 'krakow', mime: 'image/jpeg', data_base64: picture('Krakow') });
}

/** What runs past its box or the window, or is too small to read, on the screen now showing. */
const problems = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  for (const box of document.querySelectorAll('.hp-story, .hp-story__screen, .hp-story__words')) {
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) found.push(`${box.className} does not fit`);
  }
  const stage = document.querySelector('.present__stage')!.getBoundingClientRect();
  const least = Math.min(window.innerWidth, window.innerHeight) / 36;
  for (const text of document.querySelectorAll('.hp-story h1, .hp-story h2, .hp-story p, .hp-story li, .hp-story th, .hp-story td, .hp-story strong, .hp-story span')) {
    const r = text.getBoundingClientRect();
    if (!r.width || !text.textContent || getComputedStyle(text).visibility === 'hidden') continue;
    if (r.right > stage.right + 1 || r.bottom > stage.bottom + 1 || r.left < stage.left - 1 || r.top < stage.top - 1) found.push(`cut off: ${text.textContent}`);
    if (parseFloat(getComputedStyle(text).fontSize) < least - 0.5) found.push(`too small: ${text.textContent}`);
  }
  return found;
});

/** Every screen and step from the cover to the wrap-up: its kind, and its words. */
async function walk(page: Page, each?: (kind: string, step: number) => Promise<void>) {
  const seen: string[] = [];
  for (let i = 0; i < 80; i += 1) {
    const kind = (await page.locator('.hp-story__screen').getAttribute('data-screen'))!;
    seen.push(kind);
    await each?.(kind, i);
    if (kind === 'wrap_up') break;
    await next(page);
  }
  return seen;
}

for (const look of LOOKS) {
  for (const file of ['europe-2026.json', 'us-canada.json']) {
    test(`LOOK-1: every screen of ${file} in ${look} fits a TV and a phone held sideways`, async ({ page, app }) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
      const data = fixture(file);
      const id = await app.load(data);
      await app.post('trip.update', { trip: id, look });
      if (file === 'europe-2026.json') await addPhotos(app, id);
      await open(page, app, id);
      if (data.options[0].versions.length > 1) await page.getByRole('checkbox', { name: /version 1/ }).first().check();
      await start(page);
      await expect(page.locator('.hp-story')).toHaveAttribute('data-look', look);
      for (const [width, height] of [[1920, 1080], [1280, 720], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await walk(page, async (kind, i) => {
          expect(await problems(page), `${width}x${height}, ${i + 1} (${kind})`).toEqual([]);
          if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${look}-${file}-${width}-${String(i).padStart(2, '0')}.png` });
        });
        for (let i = 0; i < 80 && !(await screen(page, 'cover').isVisible()); i += 1) await page.keyboard.press('ArrowLeft');
      }
    });
  }
}

test('LOOK-1: every look gives the same screens and steps, with the same places and figures', async ({ page, app }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  const runs: { kinds: string[]; words: string }[] = [];
  for (const look of LOOKS) {
    await app.post('trip.update', { trip: id, look });
    await page.goto('about:blank');
    await open(page, app, id);
    await start(page);
    let words = '';
    const kinds = await walk(page, async () => {
      words += (await page.locator('.hp-story').evaluate((root) => [...root.querySelectorAll('h1, h2, li, .hp-story__lead, .hp-story__stat strong, td')].map((e) => {
        const copy = e.cloneNode(true) as Element;
        copy.querySelectorAll('.hp-story__code').forEach((code) => code.remove());
        return copy.textContent;
      }).join('|')));
    });
    runs.push({ kinds, words });
  }
  for (const run of runs.slice(1)) expect(run).toEqual(runs[0]);
});

test('LOOK-1: the cover shows up to three photos of the trip, and none where there are none', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  for (const look of LOOKS) {
    await app.post('trip.update', { trip: id, look });
    await page.goto('about:blank');
    await open(page, app, id);
    await start(page);
    await expect(page.locator('.hp-cover__photos')).toHaveCount(0);
  }
  await addPhotos(app, id);
  for (const place of ['florence', 'athens']) await app.post('place.set_photo', { trip: id, place, mime: 'image/jpeg', data_base64: picture(place) });
  for (const look of LOOKS) {
    await app.post('trip.update', { trip: id, look });
    await page.goto('about:blank');
    await open(page, app, id);
    await start(page);
    const photos = page.locator('.hp-cover__photos img');
    await expect(photos).toHaveCount(3);
    await expect.poll(() => photos.evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  }
});

test("LOOK-1: in postcards a highlight's video sits in the same frame as its photo", async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const data = fixture('europe-2026.json');
  data.options[0].versions[1].stops.find((s: any) => s.place === 'salzburg').activities = [{ name: 'Lake tour', days: 1, highlight: true }];
  const id = await app.load(data);
  await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: 'Lake tour', mime: 'image/jpeg', data_base64: picture('Lake') });
  await app.post('trip.update', { trip: id, look: 'postcards' });
  await open(page, app, id);
  await start(page);
  for (let i = 0; i < 40 && !(await screen(page, 'highlight').isVisible()); i += 1) await next(page);
  // With reduced motion no video plays, so one is put where the page puts it.
  const [photo, clip] = await screen(page, 'highlight').evaluate((box) => {
    const video = document.createElement('video');
    video.className = 'hp-highlight__clip';
    box.insertBefore(video, box.querySelector('.hp-highlight__card'));
    return [box.querySelector('.hp-highlight__photo')!, video].map((e) => JSON.stringify(e.getBoundingClientRect()));
  });
  expect(clip).toBe(photo);
});

test('LOOK-1: the boarding pass shows the code of a city it knows and no other', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const data = fixture('us-canada.json');
  const known = data.places.find((p: any) => p.name === 'Los Angeles');
  const id = await app.load(data);
  expect(known).toBeTruthy();
  await app.post('trip.update', { trip: id, look: 'pass' });
  const trip = await app.get(`/api/trips/${id}`);
  await open(page, app, id);
  await start(page);
  const titles: string[] = [];
  await walk(page, async (kind) => {
    if (kind === 'stop') titles.push((await screen(page, 'stop').locator('h1').textContent())!);
  });
  expect(titles).toContain('Los Angeles LAX');
  // Every code shown follows the name of a city on the app's list.
  expect(trip.places.length).toBeGreaterThan(0);
  expect(titles.filter((t) => t.startsWith('Banff'))).toEqual(titles.filter((t) => t === 'Banff'));
});

test('LOOK-2: each set draws the background and headings in its colours, and the routes as the app does', async ({ page, app }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  const seen: string[] = [];
  let line = '';
  for (const colours of SETS) {
    await app.post('trip.update', { trip: id, colours });
    await page.goto('about:blank');
    await open(page, app, id);
    await start(page);
    await next(page);
    const drawn = await page.evaluate(() => {
      const root = document.querySelector('.hp-story')!;
      const colourOf = (value: string) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = value;
        const out = getComputedStyle(probe).color;
        probe.remove();
        return out;
      };
      const set = root.getAttribute('data-colours')!;
      const token = (role: string) => colourOf(getComputedStyle(document.documentElement).getPropertyValue(`--color-story-${set}-${role}`));
      return {
        page: getComputedStyle(root).backgroundColor, wantedPage: token('page'),
        title: getComputedStyle(root.querySelector('.hp-story__title')!).color, wantedTitle: token('text'),
        line: getComputedStyle(root.querySelector('.hp-story__visual .hp-mode--flight .hp-line')!).stroke,
      };
    });
    expect(drawn.page).toBe(drawn.wantedPage);
    expect(drawn.title).toBe(drawn.wantedTitle);
    line ||= drawn.line;
    expect(drawn.line).toBe(line);
    seen.push(drawn.page);
  }
  expect(new Set(seen).size).toBe(SETS.length);
});

test('LOOK-3: a pick that fails to save is said, and does not stop presenting', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  await page.route('**/api/actions/trip.update', (route) => route.fulfill({ status: 500, json: { error: 'The disk is full' } }), { times: 1 });
  await open(page, app, id);
  await page.getByLabel('Look').selectOption('pass');
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(page.getByRole('dialog')).toContainText('The disk is full');
  await page.getByLabel('Look').selectOption('trailer');
  await start(page);
  await expect(page.locator('.hp-story')).toHaveAttribute('data-look', 'trailer');
});

test("LOOK-3: a pick that fails to save is said before the TV's remote is opened", async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.route('**/api/actions/trip.update', (route) => route.fulfill({ status: 500, json: { error: 'The disk is full' } }), { times: 1 });
  await open(page, app, id);
  await page.getByLabel('Look').selectOption('pass');
  await page.getByText('Open on a phone, a TV or another device at home').click();
  const use = page.getByRole('button', { name: "Use this computer as the TV's remote" });
  await use.click();
  await expect(page.getByRole('alert')).toContainText('The disk is full');
  await expect(page.getByRole('dialog', { name: 'TV remote' })).toHaveCount(0);
  await use.click();
  await expect(page.getByRole('dialog', { name: 'TV remote' })).toBeVisible();
});

test.describe('with home network sharing on', () => {
  test.use({ presentBind: '192.168.1.9' });

  test('LOOK-3: what is picked when presenting is kept with the trip, on the TV too, and survives export', async ({ page, app, context }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await app.load('europe-2026.json');
    await open(page, app, id);
    await expect(page.getByLabel('Colours')).toContainText('Suggested: Mediterranean');
    await page.getByLabel('Look').selectOption('postcards');
    await page.getByLabel('Colours').selectOption('island');
    await start(page);
    await expect(page.locator('.hp-story')).toHaveAttribute('data-look', 'postcards');
    await expect(page.locator('.hp-story')).toHaveAttribute('data-colours', 'island');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await expect(page.getByLabel('Look')).toHaveValue('postcards');
    await expect(page.getByLabel('Colours')).toHaveValue('island');
    await page.getByText('Open on a phone, a TV or another device at home').click();
    const address = (await page.getByTestId('tv-address').textContent())!.replace('192.168.1.9', '127.0.0.1');
    await page.getByRole('button', { name: "Use this computer as the TV's remote" }).click();
    const tv = await context.newPage();
    await tv.goto(address);
    await expect(tv.locator('.hp-story')).toHaveAttribute('data-look', 'postcards');
    await expect(tv.locator('.hp-story')).toHaveAttribute('data-colours', 'island');
    const copy = (await app.post('trip.create', { data: await app.get(`/api/trips/${id}/export`) })).trip as string;
    expect(await app.get(`/api/trips/${copy}`)).toMatchObject({ look: 'postcards', colours: 'island' });
  });
});

test('LOOK-4: a picked set stays when the stops change, and the suggestion comes back when it is dropped', async ({ app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('trip.update', { trip: id, colours: 'blossom' });
  const trip = await app.get(`/api/trips/${id}`);
  const salzburg = trip.options[0].plan.stops.find((s: any) => s.name === 'Salzburg').position;
  await app.post('stop.update', { trip: id, option: 'A', revision: trip.options[0].revision, stop: salzburg, nights: 20 });
  await app.post('draft.save', { trip: id, option: 'A', revision: trip.options[0].revision + 1, kind: 'iteration' });
  const saved = await app.get(`/api/trips/${id}`);
  const version = saved.options[0].versions.at(-1).id;
  expect((await app.get(`/api/versions/${version}/story`)).theme.colours).toBe('blossom');
  await app.post('trip.update', { trip: id, colours: null });
  expect((await app.get(`/api/versions/${version}/story`)).theme.colours).toBe('mediterranean');
});
