// Bringing a conversation in by hand (specs/0007).
import { expect, test } from './fixtures.ts';

test('AI-6: an uploaded file is kept with the trip and can be read', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  const research = page.getByRole('region', { name: 'Conversations and research' });
  await page.getByRole('tab', { name: 'Conversations and research' }).click();
  await page.getByLabel('Conversation file').setInputFiles('../specs/fixtures/sample-conversation.md');
  await expect(research.getByRole('listitem', { name: 'sample-conversation' })).toBeVisible();
  await research.getByRole('button', { name: 'Read' }).click();
  await expect(research).toContainText('We are thinking about a week in Japan.');
});

test('AI-9: a link that is not a Gemini share link is refused on screen with nothing stored', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  const research = page.getByRole('region', { name: 'Conversations and research' });
  await page.getByRole('tab', { name: 'Conversations and research' }).click();
  await research.getByRole('button', { name: 'Gemini link' }).click();
  await page.getByRole('dialog').getByLabel('Gemini share link').fill('https://example.com/chat');
  await page.getByRole('dialog').getByRole('button', { name: 'Read the link' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('not a Gemini share link');
  expect((await app.get(`/api/trips/${id}`)).conversations).toEqual([]);
});

test('AI-6: a new trip can be started from a conversation on the trips list', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New trip from a conversation' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Trip name').fill('US and Canada');
  await form.getByLabel('Bring in').selectOption({ label: 'Pasted text' });
  await form.getByLabel('Conversation or report').fill('Three weeks: Vancouver, then New York.');
  await form.getByRole('button', { name: 'Create the trip' }).click();
  await expect(page.getByRole('heading', { name: 'US and Canada', level: 1 })).toBeVisible();
  await expect(page.getByText('Make a plan for the trip US and Canada from its conversation')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conversations and research' })).toContainText('Three weeks: Vancouver, then New York.');
});

test('AI-9: a new trip from a link that cannot be read leaves no empty trip behind', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New trip from a conversation' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Trip name').fill('US and Canada');
  await form.getByLabel('Gemini share link').fill('https://example.com/chat');
  await form.getByRole('button', { name: 'Create the trip' }).click();
  await expect(form.getByRole('alert')).toContainText('not a Gemini share link');
  expect(await app.get('/api/trips')).toEqual([]);
});
