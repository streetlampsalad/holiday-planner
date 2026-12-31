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

test('AI-10: a save the assistant asks for shows at once, with nothing to confirm', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('stop.update', { trip: id, option: 'A', revision: 0, stop: 2, nights: 4 }, 'assistant');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible();
  await app.post('draft.save', { trip: id, option: 'A', revision: 1, kind: 'iteration' }, 'assistant');
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Waiting for you' })).toHaveCount(0);
});

test('AI-11: the person puts back what the assistant discarded, and is asked first if it changed since', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('stop.update', { trip: id, option: 'A', revision: 0, stop: 2, nights: 4 }, 'assistant');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await app.post('draft.discard', { trip: id, option: 'A', revision: 1 }, 'assistant');
  const list = page.getByRole('region', { name: 'Removed or replaced by the assistant' });
  await list.getByText('Removed or replaced by the assistant').click();
  await expect(list).toContainText('Discarded the unsaved changes to option A');
  await list.getByRole('button', { name: 'Put back' }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText('Changed nights from 3 to 4 at Krakow');

  await app.post('note.add', { trip: id, text: 'Book early' }, 'assistant');
  await app.post('note.update', { trip: id, note: 1, text: 'Book in March' }, 'assistant');
  await app.post('note.update', { trip: id, note: 1, text: 'Book in April' });
  await page.goto(`${app.url}/#/trip/${id}`);
  await list.getByText('Removed or replaced by the assistant').click();
  await list.getByRole('button', { name: 'Put back' }).click();
  const dialog = page.getByRole('dialog', { name: 'Put it back anyway?' });
  await expect(dialog).toContainText('changed since');
  await dialog.getByRole('button', { name: 'Put it back' }).click();
  await expect(list).toHaveCount(0);
  expect((await app.get(`/api/trips/${id}`)).notes[0].text).toBe('Book early');
});

test('AI-11: a trip the assistant deleted comes back from the trip list, or from its own page', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  await app.post('trip.delete', { trip: id }, 'assistant');
  const deleted = page.getByRole('region', { name: 'Deleted by the assistant' });
  await deleted.getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByRole('heading', { name: 'Europe 2026' })).toBeVisible();

  await app.post('trip.delete', { trip: id }, 'assistant');
  await page.goto(`${app.url}/#/`);
  await expect(page.getByText('No trips yet')).toBeVisible();
  await deleted.getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByRole('article', { name: 'Europe 2026' })).toBeVisible();
  await expect(deleted).toHaveCount(0);
});
