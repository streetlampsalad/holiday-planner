/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from './fixtures.ts';

const salzburgOf = (trip: any) => trip.places.find((p: any) => p.name === 'Salzburg').id as string;

test('SHOW-9: feedback shows on its stop and in the list, and the latest reaction stands', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const on = { kind: 'place', id: salzburgOf(await app.get(`/api/trips/${id}`)) };
  await app.post('feedback.add', { trip: id, traveller: 'Traveller B', on, reaction: 'unsure', note: 'Long way' });
  await app.post('feedback.add', { trip: id, traveller: 'Traveller B', on, reaction: 'love', note: 'Sold' });

  await page.goto(`${app.url}/#/plan/${id}/A`);
  const stop = page.getByRole('listitem', { name: /^Stop \d+, Salzburg$/ });
  await expect(stop).toContainText('Love it. Sold');
  await expect(stop).toContainText('Long way');
  await expect(stop).not.toContainText('Not sure');

  await page.goto(`${app.url}/#/trip/${id}`);
  const list = page.getByRole('region', { name: 'Feedback' });
  await expect(list).toContainText('Traveller B on Salzburg: Long way');
  await expect(list).toContainText('Traveller B on Salzburg: Love it. Sold');
  await list.getByRole('button', { name: 'Mark done: Traveller B on Salzburg' }).first().click();
  await expect(list.getByText('Done', { exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Remove: Traveller B on Salzburg' }).last().click();
  await expect(list).not.toContainText('Long way');

  await list.getByRole('button', { name: 'Add feedback' }).click();
  await page.getByLabel('Who').selectOption('Traveller A');
  await page.getByRole('textbox', { name: 'Note' }).fill('What about Siena?');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(list).toContainText('Traveller A on The whole trip: What about Siena?');
});
