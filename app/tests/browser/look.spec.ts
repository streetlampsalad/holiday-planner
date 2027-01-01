/* eslint-disable @typescript-eslint/no-explicit-any */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, test, type TestApp } from './fixtures.ts';

const tokens = JSON.parse(readFileSync(new URL('../../../design-system/tokens/tokens.json', import.meta.url), 'utf8'));
const SIZES = Object.entries(tokens.text).filter(([name]) => !name.startsWith('$')).map(([, style]: [string, any]) => `${style.$value.fontSize.value}px`);

/** Opens a screen and waits until it has its content, including the map's pins where there is a map. */
async function open(page: Page, app: TestApp, hash: string) {
  await page.goto(`${app.url}/#/${hash}`);
  await expect(page.locator('h1')).toBeVisible();
  if (/^(plan|view|compare)\//.test(hash)) await expect(page.locator('[data-testid="map"] .hp-map-label').first()).toBeVisible();
}

/** The four screens a trip is worked on. */
const screens = (id: string) => ['', `trip/${id}`, `plan/${id}/A`, `compare/${id}?v=A.1&v=A.2`];

test('UX-1: every visible text has a size from a type style, in the bundled font', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  for (const hash of screens(id)) {
    await open(page, app, hash);
    const odd = await page.evaluate((sizes) => [...document.querySelectorAll<HTMLElement>('body *')].filter((e) => {
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
      if (!own || !e.checkVisibility({ visibilityProperty: true }) || e.closest('.visually-hidden, svg')) return false;
      const style = getComputedStyle(e);
      return !sizes.includes(style.fontSize) || !style.fontFamily.startsWith('Inter');
    }).map((e) => `${e.tagName}.${e.className} ${getComputedStyle(e).fontSize} ${e.textContent!.trim().slice(0, 30)}`), SIZES);
    expect(odd, `text outside the type styles on "${hash}"`).toEqual([]);
    expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Inter' && f.status === 'loaded'); })).toBe(true);
  }
});

test('UX-2: the header has no underlined links, and on a plan it names the trip', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await open(page, app, `plan/${id}/A`);
  const header = page.getByRole('navigation', { name: 'Where you are' });
  await expect(header.getByRole('link', { name: 'Holiday Planner' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Europe 2026' })).toBeVisible();
  for (const link of await header.getByRole('link').all()) await expect(link).toHaveCSS('text-decoration-line', 'none');
});

test('UX-3: at rest, no icon button on the trip or plan screen has a border or fill', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const boxed = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.hp-icon-button')].filter((e) => {
    if (!e.checkVisibility()) return false;
    const s = getComputedStyle(e);
    const clear = (c: string) => c === 'transparent' || /, 0\)$/.test(c);
    return !clear(s.backgroundColor) || (s.borderTopStyle !== 'none' && s.borderTopWidth !== '0px' && !clear(s.borderTopColor)) || s.boxShadow !== 'none';
  }).map((e) => e.getAttribute('aria-label')));
  for (const hash of [`trip/${id}`, `plan/${id}/A`]) {
    await open(page, app, hash);
    await expect(page.locator('.hp-icon-button').first()).toBeVisible();
    expect(await boxed(), hash).toEqual([]);
  }
  // With a stop open, so that its rows of activities and ways are counted too.
  await page.locator('[data-testid="stop-2"] button[aria-expanded]').first().click();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect.poll(boxed).toEqual([]);
});

test('UX-4: the whole route of a month-long trip is on screen at 1440×900', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await open(page, app, `plan/${id}/A`);
  const rows = page.locator('.hp-route .hp-stop');
  await expect(rows).toHaveCount(10); // Eight stops, and home at both ends.
  for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 });
});

test('UX-5: the totals stay in view when the plan is scrolled to its end', async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const id = await app.load('europe-2026.json');
  await open(page, app, `plan/${id}/A`);
  const panel = page.locator('.hp-app__panel');
  await panel.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  expect(await panel.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  for (const part of [page.getByTestId('total'), page.getByTestId('travel-time')]) await expect(part).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.plan__head')).toContainText('31 nights');
  await expect(page.locator('.plan__head')).toContainText('Traveller B');
});

for (const file of ['europe-2026.json', 'us-canada.json']) {
  test(`UX-6: on opening ${file}, no leg label covers a pin or a place name`, async ({ page, app }) => {
    const id = await app.load(file);
    await open(page, app, `plan/${id}/A`);
    const labels = page.locator('.hp-leg-label:visible');
    await expect(labels.first()).toBeVisible();
    // The mode is still said to a screen reader and on hover.
    await expect(labels.first()).toHaveAttribute('aria-label', /^(Flight|Train|Bus|Car|Boat) from .+ to .+/);
    await expect(labels.first()).toHaveAttribute('title', /^(Flight|Train|Bus|Car|Boat) from .+ to .+/);
    await expect.poll(() => page.evaluate(() => {
      const boxes = (selector: string) => [...document.querySelectorAll(selector)].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.getBoundingClientRect());
      const covered = boxes('.hp-map-label .hp-pin, .hp-map-label__name');
      return boxes('.hp-leg-label').filter((a) => covered.some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
    })).toBe(0);
  });
}

test('UX-7: a trip card lists its places in order, and keeps deleting behind a menu', async ({ page, app }) => {
  await app.load('europe-2026.json');
  await open(page, app, '');
  const card = page.getByRole('article', { name: 'Europe 2026' });
  await expect(card).toContainText(['Krakow', 'Salzburg', 'Cinque Terre', 'Florence', 'Athens', 'Rhodes', 'Amsterdam'].join(' › '));
  await expect(page.getByText('Delete', { exact: true })).toBeHidden();
  await card.getByRole('button', { name: 'More for Europe 2026' }).click();
  await expect(card.getByRole('button', { name: 'Delete' })).toBeVisible();
});

test('UX-8: the trip screen shows the options first, and the rest one tab at a time', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await open(page, app, `trip/${id}`);
  const option = page.getByRole('article', { name: 'Option A' });
  for (const text of ['$34,533.31', '31 nights', '71 h 5 min', 'Traveller A', 'Traveller B']) await expect(option).toContainText(text);
  const ways = page.getByRole('region', { name: 'Ways to get between places' });
  await expect(ways).toBeHidden();
  await page.getByRole('tab', { name: /^Ways to get between places/ }).click();
  await expect(ways).toBeVisible();
  await expect(page.getByRole('region', { name: 'Trip notes' })).toBeHidden();
});

test('UX-9: a comparison starts with cost, time and nights, then gives each place one row', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await open(page, app, `compare/${id}?v=A.1&v=A.2`);
  const headers = page.locator('tbody th');
  expect((await headers.allTextContents()).slice(0, 3)).toEqual(['Total cost', 'Travel time', 'Nights away']);
  for (const place of ['Amsterdam', 'Krakow', 'Salzburg', 'Florence', 'Cinque Terre', 'Athens', 'Rhodes']) {
    const row = page.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${place}$`) }) });
    await expect(row).toHaveCount(1);
    for (const cell of await row.locator('td').all()) {
      await expect(cell).toContainText(/\d+ nights?/);
      await expect(cell).toContainText(/From .+To /s);
    }
  }
});

test('UX-10: on a new trip, adding a stop comes before the costs', async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { trip } = await app.post('trip.create', { name: 'Japan' });
  await page.goto(`${app.url}/#/plan/${trip}/A`);
  const add = page.getByRole('region', { name: 'Add a stop' });
  await expect(add).toBeInViewport({ ratio: 1 });
  const costs = page.getByText('Tickets and other costs', { exact: true });
  expect((await add.boundingBox())!.y).toBeLessThan((await costs.boundingBox())!.y);
});

for (const [width, height] of [[1280, 800], [1440, 900]]) {
  test(`UX-11: at ${width}×${height}, no screen has axe violations or scrolls sideways`, async ({ page, app }) => {
    await page.setViewportSize({ width, height });
    const id = await app.load('europe-2026.json');
    for (const hash of [...screens(id), `view/${id}.A.1`]) {
      await open(page, app, hash);
      const { violations } = await new AxeBuilder({ page }).exclude('.maplibregl-canvas').analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), hash).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), hash).toBeLessThanOrEqual(0);
    }
  });
}

/** Made-up long text of the kind research brings in: sentences, and web addresses with nowhere to break. */
const ADDRESS = 'https://example.com/transit/lakeshuttlebookingandseasondatesforthecomingsummerandautumn';
const LONG = `No private cars. Book the shuttle ahead, as seats go early and the season ends in the middle of autumn. Dates for next year were not out when this was looked up. ${ADDRESS}`;

/** Europe 2026 with long text on its second stop: on an activity and on a note. */
async function wordy(page: Page, app: TestApp) {
  const id = await app.load('europe-2026.json');
  await app.post('activity.add', { trip: id, option: 'A', revision: 0, stop: 2, name: 'Mountain lake', note: LONG, link: ADDRESS, price: 40, source: `Adult price on the operator's own page for the season: ${ADDRESS}` }, 'assistant');
  await app.post('activity.add', { trip: id, option: 'A', revision: 1, stop: 2, name: 'Salt mine', note: 'Book ahead.' });
  await app.post('stop.note_add', { trip: id, option: 'A', revision: 2, stop: 2, text: LONG }, 'assistant');
  await open(page, app, `plan/${id}/A`);
  await page.locator('[data-testid="stop-2"] button[aria-expanded]').first().click();
  return page.getByRole('listitem', { name: /^Stop 2, /i });
}

test('UX-13: long text and web addresses never run under a button, or make the panel scroll sideways', async ({ page, app }) => {
  const stop = await wordy(page, app);
  await expect(stop.getByRole('button', { name: 'Show more' }).first()).toBeVisible();
  // Every piece of text that can be seen, against every button and box it is not part of.
  const covered = () => stop.evaluate((root) => {
    const controls = [...root.querySelectorAll('button, select, input')].map((e) => ({ e, r: e.getBoundingClientRect() }));
    const found: string[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const parent = node.parentElement!;
      if (!node.textContent!.trim() || parent.closest('.visually-hidden, option')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        let { left, right, top, bottom } = rect;
        // What a box cuts off cannot be seen.
        for (let box: HTMLElement | null = parent; box && box !== root; box = box.parentElement) {
          if (getComputedStyle(box).overflowX === 'visible') continue;
          const c = box.getBoundingClientRect();
          [left, right, top, bottom] = [Math.max(left, c.left), Math.min(right, c.right), Math.max(top, c.top), Math.min(bottom, c.bottom)];
        }
        if (controls.some(({ e, r }) => !e.contains(node) && left < r.right - 1 && r.left < right - 1 && top < r.bottom - 1 && r.top < bottom - 1)) found.push(node.textContent!.slice(0, 40));
      }
    }
    return found;
  });
  const sideways = () => page.locator('.hp-app__panel').evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(await covered()).toEqual([]);
  expect(await sideways()).toBeLessThanOrEqual(0);
  // And with everything shown.
  while (await stop.getByRole('button', { name: 'Show more' }).count()) await stop.getByRole('button', { name: 'Show more' }).first().click();
  expect(await covered()).toEqual([]);
  expect(await sideways()).toBeLessThanOrEqual(0);
});

test('UX-13: a long note shows three lines until asked for the rest, and a short one has no button', async ({ page, app }) => {
  const stop = await wordy(page, app);
  const row = stop.locator('.hp-activity', { hasText: 'Mountain lake' });
  const text = row.locator('.clamped__text', { hasText: 'No private cars' });
  const lines = () => text.evaluate((e) => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)));
  expect(await lines()).toBe(3);
  const note = row.locator('.clamped', { has: page.locator('.clamped__text', { hasText: 'No private cars' }) });
  await note.getByRole('button', { name: 'Show more' }).click();
  expect(await lines()).toBeGreaterThan(3);
  expect(await text.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  await note.getByRole('button', { name: 'Show less' }).click();
  expect(await lines()).toBe(3);
  // The link is one line, and still says where it goes.
  const link = row.getByRole('link', { name: ADDRESS }).first();
  expect(await link.evaluate((e) => e.getClientRects().length === 1 && e.scrollWidth > e.clientWidth)).toBe(true);
  await expect(stop.locator('.hp-activity', { hasText: 'Salt mine' }).getByRole('button', { name: /Show (more|less)/ })).toHaveCount(0);
});

// The fixtures fail a test on any error the page raises.
test('UX-13: removing rows that hold long notes raises no error', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const rows = 20;
  for (let i = 0; i < rows; i += 1) await app.post('activity.add', { trip: id, option: 'A', revision: i, stop: 2, name: `Sight ${i + 1}`, note: LONG });
  await open(page, app, `plan/${id}/A`);
  await page.locator('[data-testid="stop-2"] button[aria-expanded]').first().click();
  const remove = page.getByRole('button', { name: /^Remove Sight/ });
  await expect(remove).toHaveCount(rows);
  for (let left = rows - 1; left >= 0; left -= 1) {
    await remove.first().click();
    await expect(remove).toHaveCount(left);
  }
});
