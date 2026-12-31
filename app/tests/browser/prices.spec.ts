import { expect, test } from './fixtures.ts';

test('LIST-9: a price typed on an activity shows beside it, in the Activities part and in compare', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('activity.add', { trip: id, option: 'A', revision: 0, stop: 2, name: 'Salt mine' });
  await page.goto(`${app.url}/#/plan/${id}/A`);
  const totals = page.getByRole('region', { name: 'Totals' });
  await expect(totals).toContainText('$34,533.31');
  await expect(totals).not.toContainText('activities');

  const stop = page.getByRole('listitem', { name: 'Stop 2, Krakow' });
  await stop.getByRole('button', { name: /^Krakow/ }).click();
  await page.getByRole('button', { name: 'Change Salt mine' }).click();
  await page.getByRole('textbox', { name: 'Price (empty if it is not counted)' }).fill('120');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(stop).toContainText('$120 each');
  await expect(totals).toContainText('$34,773.31');
  await expect(totals).toContainText('$240 activities');

  await page.goto(`${app.url}/#/compare/${id}?v=A.2&v=A.draft`);
  const row = page.getByRole('row', { name: /Krakow, things to do/ });
  await expect(row).toContainText('Salt mine, 1 day, $240');

  // Emptying the price takes it off the total again.
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await stop.getByRole('button', { name: /^Krakow/ }).click();
  await page.getByRole('button', { name: 'Change Salt mine' }).click();
  await page.getByRole('textbox', { name: 'Price (empty if it is not counted)' }).fill('');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(totals).toContainText('$34,533.31');
});
