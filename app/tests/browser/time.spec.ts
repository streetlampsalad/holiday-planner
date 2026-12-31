import { expect, test } from './fixtures.ts';

test('TIME-6: a plan and a comparison show travelling against awake time in places', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.getByTestId('time-split')).toContainText('~14% of waking time travelling · ~441 h awake in places');
  await expect(page.getByText('7 flights may leave out airport time')).toBeVisible();
  await page.goto(`${app.url}/#/compare/${id}?v=A.1&v=A.2`);
  const row = (name: string) => page.locator('tbody tr').filter({ has: page.locator('th', { hasText: name }) }).locator('td');
  await expect(row('Travel time').nth(0)).toContainText('15%');
  await expect(row('Travel time').nth(1)).toContainText('14%');
  await expect(row('Awake in places').nth(1)).toContainText('4 h 10 min more');
});

test('TIME-5: with travel times missing, the plan names them and shows no share', async ({ page, app }) => {
  const id = await app.load('us-canada.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('9 travel times missing');
  await expect(page.getByTestId('time-split')).toHaveCount(0);
});

test('TIME-4: a new flight starts with 2 hours of airport time, and TIME-6: ways of doing a leg are compared', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  const leg = page.getByRole('listitem', { name: 'Leg 3, Krakow to Salzburg' });
  await leg.getByRole('button', { name: /^Krakow to Salzburg/ }).click();
  const dialog = page.getByRole('dialog');
  const add = async (mode: string, hours: string, extra: string) => {
    await page.getByRole('button', { name: 'Add a way to get there' }).click();
    await dialog.getByLabel('Travel by', { exact: true }).selectOption({ label: mode });
    await dialog.getByLabel('On board, hours').fill(hours);
    await expect(dialog.getByLabel('Getting there, checking in and waiting, hours')).toHaveValue(extra);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await add('Train', '6', '');
  await add('Flight', '2', '2');
  await expect(leg.getByRole('radio', { name: /Flight, 4 h/ })).toBeChecked();
  await expect(leg).toContainText('2 h of it getting there, checking in and waiting');
  await expect(leg).toContainText('2 h longer than the chosen way');
  const { shortlist } = await app.get(`/api/trips/${id}`);
  expect(shortlist.at(-1)).toMatchObject({ duration_minutes: 240, extra_minutes: 120 });
});
