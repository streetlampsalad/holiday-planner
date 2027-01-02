// "Cast to TV" on the phone, and the TV going black when nothing is pressed (specs/0009, SHOW-12 and
// SHOW-20). The casting itself is tested against stand-in devices in tests/api/casting.test.ts.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { ARRIVING_MS } from '../../src/present/steps.ts';
import { expect, test } from './fixtures.ts';

const clip = readFileSync(new URL('../fixtures/tiny.webm', import.meta.url));
/** Stands in for the recorder: every video it "makes" is the same small one, which this browser can play. */
const recorder = createServer((_req, res) => res.end(clip));
test.beforeAll(async () => {
  await new Promise<void>((done) => recorder.listen(8199, '127.0.0.1', done));
});
test.afterAll(() => {
  recorder.closeAllConnections();
  recorder.close();
});

test.use({ presentBind: '192.168.1.9', restMs: '2500', recorder: `http://127.0.0.1:8199` });

async function phoneOf(page: import('@playwright/test').Page, url: string, id: string) {
  await page.goto(`${url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByText('Open on a phone, a TV or another device at home').click();
  const link = (await page.locator('a.present__link').getAttribute('href'))!.replace('192.168.1.9', '127.0.0.1');
  const phone = await page.context().newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  return { phone, link };
}

test('SHOW-12: "Cast to TV" lists the screens by name with the one used last picked, and one tap casts to it', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const { phone, link } = await phoneOf(page, app.url, id);
  const posted: unknown[] = [];
  await phone.route('**/api/cast', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { screens: ['Stand-in Lounge', 'Stand-in Spare'], last: 'Stand-in Spare', casting: null } });
    posted.push(route.request().postDataJSON());
    return route.fulfill({ json: { casting: 'Stand-in Spare' } });
  });
  await phone.goto(link);
  await phone.getByRole('button', { name: 'Cast to TV' }).click();
  const screens = phone.getByRole('group', { name: 'Screens' });
  await expect(screens.getByRole('button')).toHaveText(['Stand-in Lounge', 'Stand-in Spare']);
  await expect(screens.getByRole('button', { name: 'Stand-in Spare' })).toBeFocused();
  await screens.getByRole('button', { name: 'Stand-in Spare' }).click();
  await expect(phone.getByTestId('remote-screen')).toHaveText('Europe 2026');
  expect(posted).toEqual([{ screen: 'Stand-in Spare' }]);
});

test('SHOW-20: with nothing pressed the TV page goes black, and the next press brings the same screen back', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const { phone, link } = await phoneOf(page, app.url, id);
  const tvAddress = (await page.getByTestId('tv-address').textContent())!.replace('192.168.1.9', '127.0.0.1');
  const tv = await page.context().newPage();
  await tv.goto(tvAddress);
  await phone.goto(link);
  await phone.getByRole('button', { name: 'Show on the TV' }).click();
  const up = phone.getByTestId('remote-screen');
  const next = phone.getByRole('button', { name: 'Next' });
  const heading = tv.locator('.hp-story h1');
  await expect(heading).toHaveText('Europe 2026');

  await expect(tv.locator('#root')).toHaveClass(/tv--resting/, { timeout: 6000 });
  await expect(heading).toBeHidden();
  await next.click();
  await expect(tv.locator('#root')).not.toHaveClass(/tv--resting/);
  await expect(heading).toHaveText('Europe 2026');
  await expect(up).toHaveText('Europe 2026');
  // And the press after it moves on.
  await next.click();
  await expect(up).toHaveText('The route');
});

test('SHOW-20: next on the remote plays the video of the next step on the TV', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const { phone, link } = await phoneOf(page, app.url, id);
  const tvAddress = (await page.getByTestId('tv-address').textContent())!.replace('192.168.1.9', '127.0.0.1');
  const tv = await page.context().newPage();
  await tv.goto(tvAddress);
  await phone.goto(link);
  await phone.getByRole('button', { name: 'Show on the TV' }).click();
  const up = tv.locator('video.is-up');
  const at = () => up.evaluate((v: HTMLVideoElement) => ({ src: v.getAttribute('src'), time: v.currentTime, ended: v.ended, width: v.videoWidth }));
  const next = phone.getByRole('button', { name: 'Next' });
  // A press during a movement only ends it (SHOW-19), and a step whose video is not made yet stays the
  // page, so each press waits for the TV to have fetched ahead, and then for the movement.
  const press = async () => {
    await expect(tv.locator('video[src]:not(.is-up)')).not.toHaveCount(0);
    await next.click();
    await page.waitForTimeout(ARRIVING_MS);
  };
  // The first screen went up before any video was made, so it is the page, and stays so.
  await press();
  await expect(up).toHaveCount(1);
  await expect.poll(async () => (await at()).ended).toBe(true);
  const first = await at();
  expect(first.width).toBe(64);
  // The route takes longer to draw than the stand-in's video lasts, so one press goes to its end.
  await next.click();
  await press();
  await expect.poll(async () => (await at()).src).not.toBe(first.src);
  await expect.poll(async () => (await at()).ended).toBe(true);
  // Going back, the step before is shown as it ended.
  await phone.getByRole('button', { name: 'Back' }).click();
  await expect.poll(async () => (await at()).src).toBe(first.src);
  expect((await at()).time).toBeGreaterThan(0.9);
  await expect(phone.getByText('The 4K video of this step is not ready')).toHaveCount(0);
});

test('SHOW-23: after casting from the computer, its remote shows a code that makes a phone the remote', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.route('**/api/cast', (route) => (route.request().method() === 'GET'
    ? route.fulfill({ json: { screens: ['Stand-in Lounge'], last: null, casting: null } })
    : route.fulfill({ json: { casting: 'Stand-in Lounge' } })));
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Cast to TV' }).click();
  await page.getByRole('button', { name: 'Stand-in Lounge' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your phone' })).toBeVisible();
  const up = page.getByTestId('remote-screen');
  await expect(up).toHaveText('Europe 2026');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(up).toHaveText('The route');
  const link = (await page.getByTestId('phone-link').getAttribute('href'))!.replace('192.168.1.9', '127.0.0.1');
  const phone = await page.context().newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(link);
  // Nothing else to press: it is the remote, at the screen the TV is on.
  await expect(phone.getByTestId('remote-screen')).toHaveText('The route');
  await expect(phone.getByRole('img', { name: 'QR code for your phone' })).toHaveCount(0);
  // It can be put away.
  await page.getByText('Use your phone as the remote').click();
  await expect(page.getByRole('img', { name: 'QR code for your phone' })).toBeHidden();
});
