// What the person sees and decides when an assistant works on a trip (specs/0007).
import { expect, test } from './fixtures.ts';

test('AI-2: the draft screen lists what the assistant changed, against an unchanged saved version', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await app.post('stop.update', { trip: id, option: 'A', revision: 0, stop: 2, nights: 4 }, 'assistant');
  const changes = page.getByRole('list', { name: 'Changes' });
  await expect(changes).toContainText('Changed nights from 3 to 4 at Krakow');
  await expect(changes).toContainText('by the assistant');
  await expect(page.getByTestId('difference')).toContainText('1 night more');
});

test('AI-3: a save the assistant asks for happens only when the person confirms it', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('stop.update', { trip: id, option: 'A', revision: 0, stop: 2, nights: 4 }, 'assistant');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  const waiting = page.getByRole('region', { name: 'Waiting for you' });
  await expect(waiting).toHaveCount(0);

  await app.post('draft.save', { trip: id, option: 'A', revision: 1, kind: 'option' }, 'assistant');
  await expect(waiting).toContainText('Save option A\'s changes as a new option, keeping A as it was');
  await waiting.getByRole('button', { name: 'Decline' }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible();

  await app.post('draft.save', { trip: id, option: 'A', revision: 1, kind: 'iteration' }, 'assistant');
  await waiting.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
  const trip = await app.get(`/api/trips/${id}`);
  expect(trip.options[0].versions).toHaveLength(3);
});

test('AI-3: a deletion the assistant asks for shows on the list and the trip, and confirming it deletes', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('trip.delete', { trip: id }, 'assistant');
  await page.goto(`${app.url}/#/`);
  await expect(page.getByRole('article', { name: 'Europe 2026' })).toContainText('1 waiting for you');
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('region', { name: 'Waiting for you' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('No trips yet')).toBeVisible();
});
