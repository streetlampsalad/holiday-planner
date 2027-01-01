import { expect, fixture, test } from './fixtures.ts';

test.use({ rates: 'second' });

test('FX-2: a ticket in US dollars shows its own price and its AUD amount, and the total says the rate date', async ({ page, app }) => {
  const id = await app.load('three-countries.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  const costs = page.getByRole('region', { name: 'Other costs' });
  await page.getByRole('button', { name: 'Change Flights there and back' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/^Fixed rate/)).toHaveCount(0);
  await dialog.getByLabel('Price per person').fill('500');
  await dialog.getByLabel('Currency').selectOption('USD');
  await expect(dialog.getByLabel(/^Fixed rate/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(costs).toContainText('Flights there and back, 500 USD (819.45 AUD) each');
  await expect(page.getByTestId('rates').first()).toHaveText(/^In AUD, at exchange rates from 30 Dec/);

  // A leg and a stay in their own currencies too.
  await expect(page.getByTestId('leg-2')).toContainText('640.25 NZD (529.04 AUD) each');
  await page.getByRole('listitem', { name: 'Stop 3, Toronto' }).getByRole('button', { name: /^Toronto/ }).click();
  await expect(page.getByText('Stay 310 CAD (331.51 AUD) a night')).toBeVisible();
  await expect(page.getByText('250 CAD (267.35 AUD)')).toBeVisible();
});

test('FX-9: recording what was paid replaces the converted price, which stays on show', async ({ page, app }) => {
  const id = await app.load('three-countries.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await page.getByRole('button', { name: 'Change Rail pass' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Already paid/).fill('185.5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const costs = page.getByRole('region', { name: 'Other costs' });
  await expect(costs).toContainText('Rail pass, 120 USD (180 AUD)');
  await expect(costs).toContainText('Paid $185.50 in all');
});

test('FX-6: a version saved at older rates says what exchange rates did', async ({ page, app }) => {
  const file = fixture('three-countries.json');
  file.options[0].versions.length = 1;
  file.options[0].versions[0].saved_rates = fixture('three-countries.expected.json').saved_rates;
  const id = await app.load(file);
  // A date says its year once that is not this one, so today is held in the year of the rates.
  await page.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
  await page.goto(`${app.url}/#/trip/${id}`);
  await expect(page.getByTestId('rate-change').first()).toHaveText('Exchange rates have made it $222.25 dearer since 1 Oct');
});

test.describe('with no exchange rates', () => {
  test.use({ rates: null });
  test('FX-4: prices that cannot be converted are shown and counted', async ({ page, app }) => {
    const id = await app.load('three-countries.json');
    await page.goto(`${app.url}/#/plan/${id}/A`);
    await expect(page.getByText('Incomplete: 9 prices not converted').first()).toBeVisible();
    await expect(page.getByTestId('leg-2')).toContainText('640.25 NZD (not converted) each');
  });
});
