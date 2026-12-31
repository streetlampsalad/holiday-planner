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

test('SHOW-8: a reaction given while presenting is kept with who, which version and when', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  const heading = page.locator('.hp-story h1');
  await expect(heading).toHaveText('Europe 2026');
  await expect(page.getByRole('button', { name: 'React', exact: true })).toBeHidden();
  for (let i = 0; i < 20 && (await heading.textContent()) !== 'Salzburg'; i += 1) await page.keyboard.press('ArrowRight');

  await page.getByRole('button', { name: 'React', exact: true }).click();
  await page.getByRole('button', { name: 'Traveller B' }).click();
  const note = page.getByRole('textbox', { name: 'Note' });
  await note.fill('Six nights?');
  // Keys typed into the note stay there.
  await note.press(' ');
  await note.press('ArrowLeft');
  await expect(heading).toHaveText('Salzburg');
  await page.getByRole('button', { name: 'Not sure' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved for Traveller B');
  await expect(page.getByRole('button', { name: 'Not sure' })).toHaveAttribute('aria-pressed', 'true');

  const trip = await app.get(`/api/trips/${id}`);
  expect(trip.feedback).toMatchObject([{ traveller: 'Traveller B', on: { kind: 'place', id: salzburgOf(trip) }, reaction: 'unsure', note: 'Six nights?', version: `${id}.A.2` }]);
  expect(Date.parse(trip.feedback[0].at)).toBeGreaterThan(0);
});

test('SHOW-2: the wrap-up shows the feedback so far and takes an idea about the trip', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const on = { kind: 'place', id: salzburgOf(await app.get(`/api/trips/${id}`)) };
  await app.post('feedback.add', { trip: id, traveller: 'Traveller A', on, reaction: 'love' });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(page.locator('.hp-story h1')).toBeVisible();
  const wrapUp = page.locator('.hp-story [data-screen="wrap_up"]');
  for (let i = 0; i < 20 && !(await wrapUp.isVisible()); i += 1) await page.keyboard.press('ArrowRight');
  await expect(wrapUp).toContainText('Traveller A on Salzburg: Love it');

  await page.getByRole('button', { name: 'Add an idea' }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('What about Siena?');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(wrapUp).toContainText('Traveller A on Europe 2026: What about Siena?');

  await page.getByRole('button', { name: 'Leave the presentation' }).click();
  await expect(page.getByRole('region', { name: 'Feedback' })).toContainText('What about Siena?');
});
