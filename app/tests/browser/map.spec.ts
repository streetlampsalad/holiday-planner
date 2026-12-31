import { expect, fixture, pin, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

const open = async (page: Page, url: string, id: string) => {
  await page.goto(`${url}/#/plan/${id}/A`);
  await expect(page.getByTestId('map').locator('.hp-map-label').first()).toBeVisible();
};

/** Whether the middle of a pin is inside the map. */
async function inView(page: Page, place: string) {
  const [map, box] = await Promise.all([page.getByTestId('map').boundingBox(), pin(page, place).locator('.hp-pin').first().boundingBox()]);
  const [x, y] = [box!.x + box!.width / 2, box!.y + box!.height / 2];
  return x >= map!.x && x <= map!.x + map!.width && y >= map!.y && y <= map!.y + map!.height;
}
const PLACES = ['krakow', 'salzburg', 'cinque-terre', 'florence', 'athens', 'rhodes', 'amsterdam'];

test('MAP-2: numbered pins are in visiting order and labelled with the place name only', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  const names = ['Krakow', 'Salzburg', 'Cinque Terre', 'Florence', 'Athens', 'Rhodes', 'Amsterdam'];
  for (const [i, place] of PLACES.entries()) {
    await expect(pin(page, place)).toHaveAttribute('data-numbers', String(i + 1));
    await expect(pin(page, place).locator('.hp-map-label__name')).toHaveText(names[i]);
  }
  await expect(pin(page, 'melbourne')).toHaveAttribute('data-kind', 'home');
  await expect(pin(page, 'pisa-airport')).toHaveAttribute('data-kind', 'pass');
});

test('MAP-3: the legend lists exactly the ways of travelling in the version', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  await expect(page.getByRole('list', { name: 'Legend' }).getByRole('listitem')).toHaveText(['Flight', 'Train']);
});

test('MAP-5: selecting a leg in the list shows its segments and marks it on the map', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  await page.getByRole('button', { name: /^Florence to Athens:/ }).click();
  await expect(page.getByRole('list', { name: 'Segments' }).getByRole('listitem')).toHaveText(['Train from Florence to Pisa Airport', 'Flight from Pisa Airport to Athens']);
  await expect(page.getByTestId('map').getByRole('button', { name: 'Flight from Pisa Airport to Athens' })).toHaveAttribute('aria-pressed', 'true');
  // And from the map to the list, starting again with every destination in view.
  await page.reload();
  await page.getByTestId('map').getByRole('button', { name: 'Train from Krakow to Salzburg' }).click();
  await expect(page.getByTestId('leg-3')).toHaveAttribute('aria-current', 'true');
});

test('MAP-6: the map opens on the destinations and can show the whole journey', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  for (const place of PLACES) await expect.poll(() => inView(page, place), { message: place }).toBe(true);
  expect(await inView(page, 'melbourne')).toBe(false);
  await expect(page.getByTestId('home-direction')).toHaveText('Melbourne');
  await page.getByRole('button', { name: 'Whole journey' }).click();
  await expect.poll(() => inView(page, 'melbourne')).toBe(true);
});

test('MAP-7: compare shows the routes together and flips between them', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/compare/${id}?v=A.1&v=A.2`);
  await expect(page.getByText('6 legs shared, 3 only in the first, 3 only in the second.')).toBeVisible();
  const which = page.getByRole('group', { name: 'Which route' });
  await expect(pin(page, 'salzburg')).toBeVisible();
  // Measured from the map, so scrolling the page does not count.
  const where = async () => {
    const [map, box] = await Promise.all([page.getByTestId('map').boundingBox(), pin(page, 'krakow').boundingBox()]);
    return [Math.round(box!.x - map!.x), Math.round(box!.y - map!.y)];
  };
  const before = await where();
  await which.getByRole('button', { name: 'Option A, version 1' }).click();
  await expect(pin(page, 'cinque-terre')).toHaveAttribute('data-numbers', '4');
  await which.getByRole('button', { name: 'Option A, version 2' }).click();
  await expect(pin(page, 'cinque-terre')).toHaveAttribute('data-numbers', '3');
  expect(await where()).toEqual(before);
});

test('MAP-8: the credit for the basemap is shown', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  await expect(page.getByTestId('map-credit')).toBeVisible();
  await expect(page.getByTestId('map-credit')).toContainText('Natural Earth');
});

test.describe('with a basemap that loads', () => {
  // A stand-in style served in place of the hosted one.
  test.use({ basemap: '/stand-in-style.json' });
  test('MAP-8: it replaces the outline and the route stays', async ({ page, app }) => {
    await page.route('**/stand-in-style.json', (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'all', type: 'background' }] } }));
    await open(page, app.url, await app.load('europe-2026.json'));
    await expect(page.getByTestId('map-credit')).toContainText('Basemap from');
    await expect(page.getByRole('list', { name: 'Legend' }).getByRole('listitem')).toHaveText(['Flight', 'Train']);
    // A click on a line selects its leg, so the lines were drawn again on the new basemap.
    await page.getByTestId('map').getByRole('button', { name: 'Train from Krakow to Salzburg' }).waitFor();
    const label = (await page.getByTestId('map').getByRole('button', { name: 'Train from Krakow to Salzburg' }).boundingBox())!;
    const from = (await pin(page, 'krakow').locator('.hp-pin').first().boundingBox())!;
    const x = (from.x + from.width / 2) * 0.75 + (label.x + label.width / 2) * 0.25;
    const y = (from.y + from.height / 2) * 0.75 + (label.y + label.height / 2) * 0.25;
    await expect(async () => {
      await page.mouse.click(x, y);
      await expect(page.getByTestId('leg-3')).toHaveAttribute('aria-current', 'true', { timeout: 500 });
    }).toPass();
  });
});

test.describe('with a basemap that cannot be reached', () => {
  // An address on the app itself that does not give a map, so nothing leaves the computer.
  test.use({ basemap: '/api/no-such-map' });
  test('MAP-8: stops and routes still show on the outline map', async ({ page, app }) => {
    await open(page, app.url, await app.load('europe-2026.json'));
    await expect(pin(page, 'salzburg')).toBeVisible();
    await expect(page.getByTestId('map').getByRole('button', { name: 'Train from Krakow to Salzburg' })).toBeVisible();
    await expect(page.getByTestId('map-credit')).toContainText('Natural Earth');
  });
});

test('PLAN-3: a place put on the map by hand appears where it was put', async ({ page, app }) => {
  await open(page, app.url, await app.load('europe-2026.json'));
  await page.getByRole('textbox', { name: 'Add a stop' }).fill('Greek island');
  await page.getByRole('button', { name: 'Put “Greek island” on the map yourself' }).click();
  const map = (await page.getByTestId('map').boundingBox())!;
  const at = { x: map.width * 0.7, y: map.height * 0.7 };
  await page.getByTestId('map').click({ position: at });
  await expect(pin(page, 'greek-island')).toBeVisible();
  const box = (await pin(page, 'greek-island').locator('.hp-pin').first().boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - map.x - at.x)).toBeLessThan(6);
  expect(Math.abs(box.y + box.height / 2 - map.y - at.y)).toBeLessThan(6);
  expect(fixture('europe-2026.json').places.some((p: { id: string }) => p.id === 'greek-island')).toBe(false);
});
