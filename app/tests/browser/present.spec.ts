/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Page } from '@playwright/test';
import { routeOf, ROUTE_MOST_MS } from '../../src/present/route.ts';
import { expect, fixture, japanTrip, test, type TestApp } from './fixtures.ts';

// A presentation needs no WebGL, and the software graphics the other tests turn on for the map
// make drawing it so slow that these tests time out.
test.use({ launchOptions: { args: [] } });

async function start(page: Page, app: TestApp, id: string) {
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(screen(page, 'cover')).toBeVisible();
}
const screen = (page: Page, name: string) => page.locator(`.hp-story:not(.is-before) [data-screen="${name}"]`);
/** The legs the route's maps hold, and how many pens are still drawing them. */
const legsDrawn = async (page: Page) => [...new Set(await screen(page, 'route').locator('.hp-story__view g[data-leg]').evaluateAll((all) => all.map((g) => g.getAttribute('data-leg'))))];
const pens = (page: Page) => page.locator('.hp-story:not(.is-before) .hp-story__pen');
/** How much of each of the route's maps is seen, the whole journey's first. */
const seen = (page: Page) => page.locator('.hp-story:not(.is-before) .hp-story__view').evaluateAll((all) => all.map((v) => Number(getComputedStyle(v).opacity)));
const next = (page: Page) => page.keyboard.press('ArrowRight');
/** Waits for a movement to end, so that the next press moves on (SHOW-19). */
const settled = (page: Page) => expect(page.locator('.hp-story.is-moving')).toHaveCount(0);
const salzburgOf = (trip: any) => trip.places.find((p: any) => p.name === 'Salzburg').id as string;

/** Goes to the first screen of a kind, by the keyboard. */
async function goTo(page: Page, ready: () => Promise<boolean>) {
  for (let i = 0; i < 60 && !(await ready()); i += 1) await next(page);
}

test('SHOW-1: the app says unsaved changes are left out, and shows the saved figures', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const trip = await app.get(`/api/trips/${id}`);
  const salzburg = trip.options[0].plan.stops.find((s: any) => s.name === 'Salzburg').position;
  await app.post('stop.update', { trip: id, option: 'A', revision: trip.options[0].revision, stop: salzburg, nights: 1 });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await expect(page.getByText('Unsaved changes in option A are not shown')).toBeVisible();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await goTo(page, () => page.getByRole('heading', { name: 'In numbers' }).isVisible());
  await expect(screen(page, 'numbers')).toContainText('$34,533.31');
});

test('SHOW-3: the route draws itself as it comes up, and one press leaves it', async ({ page, app }) => {
  await start(page, app, await app.load('europe-2026.json'));
  await settled(page);
  await next(page);
  await expect(screen(page, 'route')).toBeVisible();
  await expect.poll(() => pens(page).count()).toBeGreaterThan(0);
  await expect(screen(page, 'route').locator('g[data-leg="1"]').first()).toHaveClass('hp-mode--flight');
  // Nothing is pressed, and every leg ends up drawn.
  await expect(page.locator('.hp-story.is-moving')).toHaveCount(0, { timeout: ROUTE_MOST_MS + 3000 });
  await expect(pens(page)).toHaveCount(0);
  expect(await legsDrawn(page)).toHaveLength(9);
  // "Play the route again" draws it from the start, and next during that goes to its end.
  await page.getByRole('button', { name: 'Play the route again' }).click();
  await expect.poll(() => pens(page).count()).toBeGreaterThan(0);
  await next(page);
  await expect(page.locator('.hp-story.is-moving')).toHaveCount(0, { timeout: 1000 });
  await expect(screen(page, 'route')).toBeVisible();
  await next(page);
  await expect(page.locator('.hp-story:not(.is-before) [data-screen="stop"]')).toBeVisible();
  // Going back, the route is shown finished.
  await settled(page);
  await page.keyboard.press('ArrowLeft');
  await expect(screen(page, 'route')).toBeVisible();
  await expect(pens(page)).toHaveCount(0);
});

test('SHOW-3: the camera shows the flights on the whole journey and Japan close up, and ends close up', async ({ page, app }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
  const id = await app.load(japanTrip());
  const route = routeOf(await app.get(`/api/versions/${id}.A.1/story`));
  expect(route.regions).toHaveLength(1);
  await start(page, app, id);
  await settled(page);
  await next(page);
  await expect.poll(() => pens(page).count()).toBeGreaterThan(0);
  /** Holds every movement at one instant of the drawing. */
  const at = async (time: number) => {
    await page.evaluate((ms) => document.getAnimations().forEach((movement) => {
      movement.pause();
      movement.currentTime = ms;
    }), time);
    return seen(page);
  };
  const middle = (i: number) => route.draws[i].start + route.draws[i].length / 2;
  expect(await at(middle(0))).toEqual([1, 0]);
  expect((await at(middle(2)))[1]).toBe(1);
  expect(await at(middle(route.draws.length - 1))).toEqual([1, 0]);
  expect(await at(route.total)).toEqual([0, 1]);
  await next(page);
  await expect(page.locator('.hp-story.is-moving')).toHaveCount(0);
  expect(await seen(page)).toEqual([0, 1]);

  // Close up, the places of Japan fill the map, and the whole journey is in a corner.
  const { pins, map } = await page.locator('.hp-story:not(.is-before) .hp-story__view:not(.is-away)').evaluate((view) => {
    const boxes = [...view.querySelectorAll('circle.hp-story__dot:not(.hp-story__dot--pass)')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0);
    const inside = view.getBoundingClientRect();
    const onMap = boxes.filter((r) => r.left >= inside.left && r.right <= inside.right && r.top >= inside.top && r.bottom <= inside.bottom);
    return {
      pins: { width: Math.max(...onMap.map((r) => r.right)) - Math.min(...onMap.map((r) => r.left)), height: Math.max(...onMap.map((r) => r.bottom)) - Math.min(...onMap.map((r) => r.top)), count: onMap.length },
      map: { width: inside.width, height: inside.height },
    };
  });
  expect(pins.count).toBe(4);
  expect(Math.max(pins.width / map.width, pins.height / map.height)).toBeGreaterThan(0.5);
  await expect(page.locator('.hp-story:not(.is-before) .hp-story__inset')).toBeVisible();
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/japan-rest.png` });
    await page.getByRole('button', { name: 'Play the route again' }).click();
    await expect.poll(() => pens(page).count()).toBeGreaterThan(0);
    for (const [name, time] of [['out', middle(0) + 500], ['zoom', route.moves[0].start + route.moves[0].length * 0.5], ['japan', middle(3)]] as const) {
      await at(time);
      await page.screenshot({ path: `${process.env.SHOTS}/japan-${name}.png` });
    }
  }
});

test('SHOW-3: with reduced motion, every leg is shown at once on the finished map', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, app, await app.load('europe-2026.json'));
  await next(page);
  expect(await legsDrawn(page)).toHaveLength(9);
  await expect(pens(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('SHOW-4: the Salzburg screen says how long, when and how to get there, without the stop notes', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const trip = fixture('europe-2026.json');
  trip.options[0].versions[1].stops.find((s: any) => s.place === 'salzburg').notes = [{ text: 'Surprise dinner booking', author: 'user' }];
  await start(page, app, await app.load(trip));
  await goTo(page, () => page.getByRole('heading', { name: 'Salzburg' }).isVisible());
  const stop = screen(page, 'stop');
  await expect(stop).toContainText('6 nights, 18 May to 24 May');
  await expect(stop).toContainText('Train from Krakow to Salzburg');
  await expect(stop).toContainText('8 h 30 min getting there');
  await expect(stop.locator('svg')).toBeVisible();
  let seen = '';
  for (let i = 0; i < 20; i += 1) {
    seen += await page.locator('.present').innerText();
    await next(page);
  }
  expect(seen).not.toContain('Surprise');
});

test('SHOW-6: a presentation runs from cover to wrap-up and back with only the keyboard', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Start presenting' }).focus();
  await page.keyboard.press('Enter');
  await expect(screen(page, 'cover')).toBeVisible();
  await goTo(page, () => screen(page, 'wrap_up').isVisible());
  await expect(screen(page, 'wrap_up')).toBeVisible();
  for (let i = 0; i < 60 && !(await screen(page, 'cover').isVisible()); i += 1) await page.keyboard.press('ArrowLeft');
  await expect(screen(page, 'cover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.present')).toHaveCount(0);
});

/** What runs past its box or the window on the screen now showing. */
const overflowing = (page: Page) => page.evaluate(() => {
  const problems: string[] = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) problems.push('the page scrolls sideways');
  for (const box of document.querySelectorAll('.hp-story:not(.is-before), .hp-story:not(.is-before) .hp-story__screen, .hp-story:not(.is-before) .hp-story__words')) {
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) problems.push(`${box.className} does not fit`);
  }
  const stage = document.querySelector('.present__stage')!.getBoundingClientRect();
  for (const text of document.querySelectorAll('.hp-story:not(.is-before) h1, .hp-story:not(.is-before) p, .hp-story:not(.is-before) li, .hp-story:not(.is-before) th, .hp-story:not(.is-before) td, .hp-story:not(.is-before) strong')) {
    const r = text.getBoundingClientRect();
    if (r.width && (r.right > stage.right + 1 || r.bottom > stage.bottom + 1 || r.left < stage.left - 1)) problems.push(`cut off: ${text.textContent}`);
  }
  return problems;
});

for (const file of ['europe-2026.json', 'us-canada.json']) {
  test(`SHOW-6: every screen of ${file} fits a TV and a phone held sideways`, async ({ page, app }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // A full-screen window cannot be resized, and SHOW-11 has its own test.
    await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
    const data = fixture(file);
    const id = await app.load(data);
    const version = data.options[0].versions.length;
    await page.goto(`${app.url}/#/trip/${id}`);
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    if (version > 1) await page.getByRole('checkbox', { name: /version 1/ }).first().check();
    await page.getByRole('button', { name: 'Start presenting' }).click();
    await expect(screen(page, 'cover')).toBeVisible();
    for (const [width, height] of [[1920, 1080], [1280, 720], [844, 390]]) {
      await page.setViewportSize({ width, height });
      for (let i = 0; i < 40; i += 1) {
        const name = await page.locator('.hp-story:not(.is-before) .hp-story__screen').getAttribute('data-screen');
        expect(await overflowing(page), `${width}x${height}, screen ${i + 1} (${name})`).toEqual([]);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${file}-${width}-${String(i).padStart(2, '0')}.png` });
        if (name === 'wrap_up') break;
        await next(page);
      }
      for (let i = 0; i < 40 && !(await screen(page, 'cover').isVisible()); i += 1) await page.keyboard.press('ArrowLeft');
    }
  });
}

/** The writing on the screen now showing that is under 1/36 of the window's height. */
const tooSmall = (page: Page) => page.evaluate(() => {
  const least = window.innerHeight / 36 - 0.5;
  const found: string[] = [];
  const texts = document.createTreeWalker(document.querySelector('.hp-story:not(.is-before)')!, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (!node.textContent!.trim()) continue;
    const holder = node.parentElement as Element;
    // Writing on a map is scaled with the map.
    const scale = holder instanceof SVGGraphicsElement ? holder.getScreenCTM()!.a : 1;
    const size = parseFloat(getComputedStyle(holder).fontSize) * scale;
    if (size < least) found.push(`${size.toFixed(1)}px: ${node.textContent}`);
  }
  return found;
});

for (const file of ['europe-2026.json', 'us-canada.json']) {
  test(`SHOW-18: every screen of ${file} can be read from the couch`, async ({ page, app }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
    const data = fixture(file);
    const id = await app.load(data);
    await page.goto(`${app.url}/#/trip/${id}`);
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    if (data.options[0].versions.length > 1) await page.getByRole('checkbox', { name: /version 1/ }).first().check();
    await page.getByRole('button', { name: 'Start presenting' }).click();
    await expect(screen(page, 'cover')).toBeVisible();
    for (const [width, height] of [[1920, 1080], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      for (let i = 0; i < 40; i += 1) {
        const name = await page.locator('.hp-story:not(.is-before) .hp-story__screen').getAttribute('data-screen');
        expect(await tooSmall(page), `${width}x${height}, screen ${i + 1} (${name})`).toEqual([]);
        if (name === 'wrap_up') break;
        await next(page);
      }
      for (let i = 0; i < 40 && !(await screen(page, 'cover').isVisible()); i += 1) await page.keyboard.press('ArrowLeft');
    }
  });
}

test('SHOW-18: a list too long for the screen shows what fits and says how many more', async ({ page, app }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const id = await app.load('europe-2026.json');
  const on = { kind: 'place', id: salzburgOf(await app.get(`/api/trips/${id}`)) };
  for (let i = 1; i <= 25; i += 1) await app.post('feedback.add', { trip: id, traveller: 'Traveller A', on, note: `Idea number ${i}` });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(screen(page, 'cover')).toBeVisible();
  await goTo(page, () => screen(page, 'wrap_up').isVisible());
  await expect(screen(page, 'wrap_up')).toContainText(/and \d+ more/);
  expect(await tooSmall(page)).toEqual([]);
  expect(await overflowing(page)).toEqual([]);
});

test('SHOW-18: a comparison too big for the screen keeps the reason and says how many places are left out', async ({ page, app }) => {
  await page.setViewportSize({ width: 700, height: 700 });
  const data = fixture('europe-2026.json');
  const [first, second] = data.options[0].versions;
  second.reason = 'Swap Florence and Cinque Terre to cut travel time, then keep going. '.repeat(8);
  for (const stop of first.stops.slice(1)) stop.nights += 1;
  const id = await app.load(data);
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('checkbox', { name: /version 1/ }).first().check();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(screen(page, 'cover')).toBeVisible();
  await goTo(page, () => screen(page, 'comparison').isVisible());
  const comparison = screen(page, 'comparison');
  await expect(comparison).toContainText(/and \d+ more places that differ/);
  await expect(comparison.getByRole('row', { name: /^Why/ })).toContainText('Swap Florence');
  expect(await tooSmall(page)).toEqual([]);
  expect(await overflowing(page)).toEqual([]);
});

test('SHOW-11: presenting goes full screen, and leaving it leaves full screen', async ({ page, app }) => {
  await start(page, app, await app.load('europe-2026.json'));
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.getByRole('button', { name: 'Leave the presentation' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await expect(page.locator('.present')).toHaveCount(0);
});

test('SHOW-8: a reaction given while presenting is kept with who, which version and when', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const heading = page.locator('.hp-story:not(.is-before) h1');
  await expect(heading).toHaveText('Europe 2026');
  await expect(page.getByRole('button', { name: 'React', exact: true })).toBeHidden();
  for (let i = 0; i < 20 && (await heading.textContent()) !== 'Salzburg'; i += 1) await page.keyboard.press('ArrowRight');

  await page.getByRole('button', { name: 'React', exact: true }).click();
  await page.getByRole('button', { name: 'Traveller B' }).click();
  const note = page.getByRole('textbox', { name: 'Note' });
  await note.fill('Six nights?');
  // Keys typed into the note stay there.
  await note.press(' ');
  await note.press('ArrowLeft');
  await expect(heading).toHaveText('Salzburg');
  await page.getByRole('button', { name: 'Not sure' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved for Traveller B');
  await expect(page.getByRole('button', { name: 'Not sure' })).toHaveAttribute('aria-pressed', 'true');

  const trip = await app.get(`/api/trips/${id}`);
  expect(trip.feedback).toMatchObject([{ traveller: 'Traveller B', on: { kind: 'place', id: salzburgOf(trip) }, reaction: 'unsure', note: 'Six nights?', version: `${id}.A.2` }]);
  expect(Date.parse(trip.feedback[0].at)).toBeGreaterThan(0);
});

test('SHOW-2: the wrap-up shows the feedback so far and takes an idea about the trip', async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await app.load('europe-2026.json');
  const on = { kind: 'place', id: salzburgOf(await app.get(`/api/trips/${id}`)) };
  await app.post('feedback.add', { trip: id, traveller: 'Traveller A', on, reaction: 'love' });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(page.locator('.hp-story:not(.is-before) h1')).toBeVisible();
  const wrapUp = page.locator('.hp-story:not(.is-before) [data-screen="wrap_up"]');
  for (let i = 0; i < 20 && !(await wrapUp.isVisible()); i += 1) await page.keyboard.press('ArrowRight');
  await expect(wrapUp).toContainText('Traveller A on Salzburg: Love it');

  await page.getByRole('button', { name: 'Add an idea' }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('What about Siena?');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(wrapUp).toContainText('Traveller A on Europe 2026: What about Siena?');

  await page.getByRole('button', { name: 'Leave the presentation' }).click();
  await expect(page.getByRole('region', { name: 'Feedback' })).toContainText('What about Siena?');
});

test.describe('with home network sharing on', () => {
  test.use({ presentBind: '192.168.1.9' });

  test('SHOW-8: the link opens the presentation on another device, and feedback given there is kept', async ({ page, app, context }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await app.load('europe-2026.json');
    await page.goto(`${app.url}/#/trip/${id}`);
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await page.getByText('Open on a phone, a TV or another device at home').click();
    await expect(page.getByRole('img', { name: 'QR code of the link' })).toBeVisible();
    const link = (await page.locator('a.present__link').getAttribute('href'))!;
    expect(link).toMatch(/^http:\/\/192\.168\.1\.9:\d+\/\?code=/);

    const phone = await context.newPage();
    await phone.setViewportSize({ width: 844, height: 390 });
    await phone.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    phone.on('pageerror', (e) => errors.push(e.message));
    await phone.goto(link.replace('192.168.1.9', '127.0.0.1'));
    await phone.getByRole('button', { name: 'Present on this screen' }).click();
    const heading = phone.locator('.hp-story:not(.is-before) h1');
    await expect(heading).toHaveText('Europe 2026');
    for (let i = 0; i < 20 && (await heading.textContent()) !== 'Salzburg'; i += 1) await next(phone);
    await phone.getByRole('button', { name: 'React', exact: true }).click();
    await phone.getByRole('button', { name: 'Traveller B' }).click();
    await phone.getByRole('textbox', { name: 'Note' }).fill('Six nights?');
    await phone.getByRole('button', { name: 'Not sure' }).click();
    await expect(phone.getByRole('status')).toHaveText('Saved for Traveller B');
    expect(errors).toEqual([]);

    const trip = await app.get(`/api/trips/${id}`);
    expect(trip.feedback).toMatchObject([{ traveller: 'Traveller B', on: { kind: 'place', id: salzburgOf(trip) }, reaction: 'unsure', note: 'Six nights?', version: `${id}.A.2` }]);
    expect(Date.parse(trip.feedback[0].at)).toBeGreaterThan(0);
  });

  test('SHOW-7: making a new link stops the old one working', async ({ page, app, context }) => {
    await page.goto(`${app.url}/#/trip/${await app.load('europe-2026.json')}`);
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await page.getByText('Open on a phone, a TV or another device at home').click();
    const shown = page.locator('a.present__link');
    const old = (await shown.getAttribute('href'))!;
    await page.getByRole('button', { name: /Make new addresses/ }).click();
    await expect(shown).not.toHaveAttribute('href', old);
    const phone = await context.newPage();
    const answer = await phone.goto(old.replace('192.168.1.9', '127.0.0.1'));
    expect(answer!.status()).toBe(403);
  });
});

test('SHOW-7: with sharing off, the app says how to turn it on instead of showing a link', async ({ page, app }) => {
  await page.goto(`${app.url}/#/trip/${await app.load('europe-2026.json')}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByText('Open on a phone, a TV or another device at home').click();
  await expect(page.getByText('Home network sharing is off')).toBeVisible();
  await expect(page.locator('a.present__link')).toHaveCount(0);
});
