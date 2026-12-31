// "Cast to TV" on the phone, and the TV going black when nothing is pressed (specs/0009, SHOW-12 and
// SHOW-20). The casting itself is tested against stand-in devices in tests/api/casting.test.ts.
import { expect, test } from './fixtures.ts';

test.use({ presentBind: '192.168.1.9', restMs: '2500' });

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
