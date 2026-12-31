// Bringing a conversation in by hand (specs/0007).
import { expect, test } from './fixtures.ts';

test('AI-6: an uploaded file is kept with the trip and can be read', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  const research = page.getByRole('region', { name: 'Conversations and research' });
  await page.getByLabel('Conversation file').setInputFiles('../specs/fixtures/sample-conversation.md');
  await expect(research.getByRole('listitem', { name: 'sample-conversation' })).toBeVisible();
  await research.getByRole('button', { name: 'Read' }).click();
  await expect(research).toContainText('We are thinking about a week in Japan.');
});

test('AI-9: a link that is not a Gemini share link is refused on screen with nothing stored', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/trip/${id}`);
  const research = page.getByRole('region', { name: 'Conversations and research' });
  await research.getByRole('button', { name: 'Gemini link' }).click();
  await page.getByRole('dialog').getByLabel('Gemini share link').fill('https://example.com/chat');
  await page.getByRole('dialog').getByRole('button', { name: 'Read the link' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('not a Gemini share link');
  expect((await app.get(`/api/trips/${id}`)).conversations).toEqual([]);
});
