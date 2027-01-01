/* eslint-disable @typescript-eslint/no-explicit-any */
import { execFileSync } from 'node:child_process';
import { createRecorderServer } from '../../src/recorder/server.ts';
import { trimClip } from '../../src/recorder/trim.ts';
import { expect, fixture, test } from './fixtures.ts';
import type { Page } from '@playwright/test';

// A video added by hand is shortened by the real recorder service.
const PORT = 8291 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 100;
test.use({ recorder: `http://127.0.0.1:${PORT}` });
const recorder = createRecorderServer(() => Promise.reject(new Error('No videos are made in this test')), trimClip);
test.beforeAll(async () => new Promise<void>((done) => recorder.listen(PORT, '127.0.0.1', done)));
test.afterAll(() => {
  recorder.closeAllConnections();
  recorder.close();
});
/** One second of moving test picture. */
const video = () => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);

const dialog = (page: Page) => page.getByRole('dialog');
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const submit = async (page: Page, name: string) => {
  await dialog(page).getByRole('button', { name, exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
};
const fill = (page: Page, label: string, value: string) => dialog(page).getByLabel(label, { exact: true }).fill(value);

async function addStop(page: Page, name: string, country: string) {
  await page.getByRole('textbox', { name: 'Add a stop' }).fill(name);
  await page.getByRole('button', { name: `${name} ${country}`, exact: true }).click();
  await expect(page.getByRole('listitem', { name: new RegExp(`, ${name}$`) }).first()).toBeVisible();
}

test('ACT-2: every action that has a screen can be done by hand', async ({ page, app }) => {
  test.setTimeout(240_000);
  const done = new Set<string>();
  page.on('request', (r) => {
    const action = r.url().match(/\/api\/actions\/(.+)$/)?.[1];
    if (action) done.add(action);
  });
  // The header's way back to the trip, and the tabs on the trip screen.
  const overview = (name = 'Japan') => page.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name }).click();
  const tab = (name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click();
  const saved = async (action: string) => expect.poll(() => done.has(action), { message: action }).toBe(true);

  await page.goto(app.url);
  await press(page, 'New trip');
  await fill(page, 'Trip name', 'Japan');
  await submit(page, 'Create');
  await expect(page.getByRole('heading', { name: 'Japan' })).toBeVisible();
  const id = page.url().match(/plan\/([^/]+)/)![1];

  await overview();
  await press(page, 'Trip settings');
  await fill(page, 'Leaving from', 'Melbourne');
  await dialog(page).getByRole('button', { name: 'Melbourne Australia', exact: true }).click();
  await fill(page, 'Start date', '2027-04-01');
  await submit(page, 'Save');
  await expect(page.getByText(/Leaving from Melbourne/)).toBeVisible();

  await page.getByRole('link', { name: 'Open plan' }).click();
  await addStop(page, 'Tokyo', 'Japan');
  await addStop(page, 'Kyoto', 'Japan');
  const tokyo = page.getByRole('listitem', { name: 'Stop 1, Tokyo' });
  // The app filled in what they cost with its own estimates. Blank them, and have them filled again.
  for (const name of ['Tokyo', 'Kyoto']) {
    const stop = page.getByRole('listitem', { name: new RegExp(`, ${name}$`) });
    await stop.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await stop.getByRole('button', { name: /^~.* a day each$/ }).click();
    await fill(page, "Per person, per night (empty for the plan's daily spend)", '');
    await submit(page, 'Save');
    await expect(stop.getByRole('button', { name: 'No daily spend' })).toBeVisible();
    await press(page, 'Place and rate');
    await fill(page, 'Stay, per night for everyone', '');
    await submit(page, 'Save');
    await expect(stop.getByText('Nightly rate missing')).toBeVisible();
    await stop.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  }
  await press(page, "Estimate what's missing");
  await expect(tokyo.getByText(/~.*\/day/)).toBeVisible();
  await press(page, 'Undo');
  await expect(tokyo.getByText(/\/day/)).toHaveCount(0);
  await press(page, 'One night more in Tokyo');
  await expect(tokyo.getByLabel('Nights in Tokyo')).toHaveText('2 nights');

  // Activities and notes.
  await tokyo.getByRole('button', { name: /^Tokyo/ }).click();
  await page.getByRole('textbox', { name: 'New activity at Tokyo' }).fill('Fish market');
  await tokyo.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(tokyo.getByText('1 of 2 days planned, 1 day free').first()).toBeVisible();
  await page.getByLabel('Day for Fish market').selectOption('2');
  await expect(page.getByLabel('Day for Fish market')).toHaveValue('2');
  await press(page, 'Half a day more for Fish market');
  await expect(page.getByLabel('Time needed for Fish market')).toHaveText('1.5 days');
  // A highlight's video, put on and taken off where its photo is changed (CLIP-2).
  await press(page, 'Highlight Fish market');
  await press(page, 'Add a photo of Fish market');
  await dialog(page).locator('input[accept="video/*"]').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: video() });
  await saved('activity.set_clip');
  await dialog(page).getByRole('button', { name: 'Remove video' }).click();
  await saved('activity.remove_clip');
  await submit(page, 'Close');
  await press(page, 'Add a note');
  await fill(page, 'Note', 'Go early');
  await submit(page, 'Save');
  await press(page, 'Change note 1');
  await fill(page, 'Note', 'Go very early');
  await submit(page, 'Save');
  await expect(tokyo.getByText('Go very early')).toBeVisible();
  await press(page, 'Remove note 1');
  await saved('stop.note_remove');
  await press(page, 'Change Fish market');
  await dialog(page).getByLabel('Move to another stop').selectOption('2');
  await submit(page, 'Save');
  await page.getByRole('listitem', { name: 'Stop 2, Kyoto' }).getByRole('button', { name: /^Kyoto/ }).click();
  await press(page, 'Remove Fish market');
  await saved('activity.remove');

  // Order of stops and undo.
  await press(page, 'Move Kyoto earlier');
  await expect(page.getByRole('listitem', { name: 'Stop 1, Kyoto' })).toBeVisible();
  await page.getByRole('listitem', { name: 'Stop 1, Kyoto' }).getByRole('button', { name: /^Kyoto/ }).click();
  await press(page, 'Remove Kyoto');
  await expect(page.getByRole('listitem', { name: /Kyoto/ })).toHaveCount(0);
  await press(page, 'Undo');
  await expect(page.getByRole('listitem', { name: 'Stop 1, Kyoto' })).toBeVisible();

  // A leg's transport.
  const leg = page.getByRole('listitem', { name: 'Leg 2, Kyoto to Tokyo' });
  await leg.getByRole('button', { name: /^Kyoto to Tokyo/ }).click();
  await press(page, 'Add a way to get there');
  await fill(page, 'On board, hours', '3');
  await fill(page, 'Price per person', '120');
  await submit(page, 'Add');
  await expect(leg.getByRole('radio', { name: /Train, 3 h, \$120 each/ })).toBeChecked();
  await press(page, 'Change Train, 3 h, $120 each');
  await fill(page, 'Price per person', '130');
  await submit(page, 'Save');
  await expect(leg.getByRole('radio', { name: /\$130 each/ })).toBeChecked();
  await press(page, 'Nights and split');
  await fill(page, 'Nights spent on the way', '1');
  await submit(page, 'Save');
  await saved('leg.update');
  await press(page, 'Remove Train, 3 h, $130 each');
  await saved('transport.remove');
  // A dialog opened before the plan shows this would rightly be refused as out of date (VER-8).
  await expect(leg.getByText('No transport chosen')).toBeVisible();

  await press(page, 'Set when you leave home');
  await fill(page, 'Leave home at', '11:00');
  await fill(page, 'Get home at', '18:00');
  await submit(page, 'Save');
  await expect(page.getByText('Home · leave at 11:00')).toBeVisible();

  // Tickets, costs and daily spend.
  await press(page, 'Add a ticket');
  await fill(page, 'Ticket name', 'Return flights');
  await fill(page, 'Price per person', '1500');
  await dialog(page).getByLabel('Melbourne to Kyoto').check();
  await dialog(page).getByLabel('Tokyo to Melbourne').check();
  await submit(page, 'Add');
  await expect(page.getByTestId('total')).toHaveText('$3,000');
  await press(page, 'Change Return flights');
  await fill(page, 'Price per person', '1600');
  await submit(page, 'Save');
  await expect(page.getByTestId('total')).toHaveText('$3,200');
  await press(page, 'Remove Return flights');
  await saved('ticket.remove');
  await press(page, 'Add a cost');
  await fill(page, 'What it is', 'Insurance');
  await fill(page, 'Amount', '200');
  await submit(page, 'Add');
  await press(page, 'Change Insurance');
  await fill(page, 'Amount', '250');
  await submit(page, 'Save');
  await expect(page.getByTestId('total')).toHaveText('$250');
  await press(page, 'Remove Insurance');
  await saved('cost.remove');
  await press(page, 'Change daily spend');
  await fill(page, 'Per person, per night', '150');
  await submit(page, 'Save');
  await expect(page.getByTestId('total')).toHaveText('$900');

  // Saving, discarding, starting again from history, keeping both.
  await press(page, 'Save');
  await submit(page, 'Save');
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
  await press(page, 'One night more in Tokyo');
  await press(page, 'Discard');
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
  await overview();
  await press(page, 'Start from this');
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible();
  await press(page, 'Keep both');
  await submit(page, 'Keep both');
  await expect(page).toHaveURL(new RegExp(`plan/${id}/B$`));

  // Options, notes and places.
  await overview();
  await press(page, 'Rename option B');
  await fill(page, 'Option name', 'Longer');
  await submit(page, 'Save');
  const b = page.getByRole('article', { name: 'Option B' });
  await expect(b.getByRole('heading', { name: 'Longer' })).toBeVisible();
  await b.getByRole('button', { name: 'Choose this one' }).click();
  await expect(page.getByText('Not chosen')).toBeVisible();
  await b.getByRole('button', { name: 'Reopen the choice' }).click();
  await expect(page.getByText('Not chosen')).toHaveCount(0);
  await tab('Notes');
  const notes = page.getByRole('region', { name: 'Trip notes' });
  await notes.getByRole('button', { name: 'Add a note' }).click();
  await fill(page, 'Note', 'Cherry blossom');
  await submit(page, 'Save');
  await press(page, 'Change trip note 1');
  await fill(page, 'Note', 'Cherry blossom season');
  await submit(page, 'Save');
  await press(page, 'Remove trip note 1');
  await saved('note.remove');
  await tab('Places');
  await press(page, 'Add a place');
  await fill(page, 'Place name', 'Nara');
  await fill(page, 'Latitude', '34.68');
  await fill(page, 'Longitude', '135.8');
  await submit(page, 'Add');
  await press(page, 'Change Nara');
  await fill(page, 'Place name', 'Nara Park');
  await submit(page, 'Save');
  await press(page, 'Remove Nara Park');
  await saved('place.remove');

  await tab('Conversations and research');
  const research = page.getByRole('region', { name: 'Conversations and research' });
  await research.getByRole('button', { name: 'Paste text' }).click();
  await fill(page, 'Conversation or report', '# Japan chat\nTokyo first.');
  await submit(page, 'Add');
  await research.getByRole('button', { name: 'Read' }).click();
  await expect(research.getByText('Tokyo first.')).toBeVisible();
  await press(page, 'Remove Japan chat');
  await submit(page, 'Remove');
  await saved('conversation.remove');

  // When to go. The lookups answer from here, so nothing leaves the app.
  await page.route('**/api/actions/conditions.get_*', (route) => route.fulfill({ json: { trip: id, summary: 'Looked up' } }));
  await page.route('**/api/parks?*', (route) => route.fulfill({ json: [{ id: 'park-1', name: 'Made-up Park', resort: 'Made-up Park' }] }));
  await page.goto(`${app.url}/#/when/${id}/A`);
  await page.getByLabel('Leaving on').fill('2027-10-04');
  await page.getByRole('button', { name: /^(Compare|Show)$/ }).click();
  await page.getByRole('button', { name: 'Use this date' }).last().click();
  await saved('plan.set_start_date');

  await tab('Holidays and events');
  await press(page, 'Add a date');
  await fill(page, 'Name', 'Autumn fair');
  await fill(page, 'First day', '2027-10-09');
  await submit(page, 'Add');
  await press(page, 'Change Autumn fair');
  await fill(page, 'Name', 'Harvest fair');
  await submit(page, 'Change');
  await press(page, 'Remove Harvest fair');
  await saved('conditions.remove_date');
  await press(page, 'Get holidays');
  await saved('conditions.get_holidays');
  await page.getByRole('textbox', { name: 'Park name' }).fill('Made-up');
  await press(page, 'Find');
  await press(page, 'Made-up Park');
  await press(page, 'Get hours for Made-up Park');
  await saved('conditions.get_park_hours');

  await tab('Places and flights');
  await press(page, 'Get weather');
  await saved('conditions.get_weather');
  await press(page, 'Get crowds');
  await saved('conditions.get_crowds');
  await press(page, 'Add a flight price');
  await fill(page, 'Price each, AUD', '1800');
  await submit(page, 'Save');
  await press(page, 'Remove the January price');
  await saved('conditions.remove_fare');
  await page.locator('summary').filter({ hasText: 'Tokyo' }).click();
  await press(page, 'Change Tokyo in October');
  await fill(page, 'Average high, °C', '22');
  await submit(page, 'Save');
  await press(page, 'Clear Tokyo in October');
  await saved('conditions.clear_month');

  // The trip itself.
  await page.getByRole('link', { name: 'Japan' }).first().click();
  await page.getByRole('link', { name: 'Holiday Planner' }).click();
  const menu = () => press(page, 'More for Japan');
  // Each of these moves the trip's card to the other list, which closes a menu opened too soon.
  const archived = page.getByRole('region', { name: 'Archived trips' });
  await menu();
  await press(page, 'Archive');
  await expect(archived).toBeVisible();
  await menu();
  await press(page, 'Restore');
  await expect(archived).toHaveCount(0);
  await menu();
  await press(page, 'Delete');
  await submit(page, 'Delete');
  await expect(page.getByText('No trips yet.')).toBeVisible();

  const all = (await app.get('/api/actions')).map((a: any) => a.name);
  const later = /^feedback\.|^(place|activity)\.(set|remove)_photo$/;
  expect([...done].sort()).toEqual(all.filter((a: string) => !later.test(a)).sort());
});

test('DATA-9: the empty trip list says no backup is needed to start', async ({ page, app }) => {
  await page.goto(app.url);
  await expect(page.getByText('No trips yet. Choose New trip to start one, or New trip from a conversation to bring in a Gemini chat. Import a backup is only for a trip you saved earlier with Export.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import a backup' })).toBeVisible();
  await expect(page.getByText(/trip file/i)).toHaveCount(0);
});

test('PLAN-1: the home screen lists each trip with its options, nights and total', async ({ page, app }) => {
  await app.load('europe-2026.json');
  await app.load('us-canada.json');
  await page.goto(app.url);
  const europe = page.getByRole('article', { name: 'Europe 2026' });
  await expect(europe).toContainText('31 nights away');
  await expect(europe).toContainText('$34,533.31');
  await expect(page.getByRole('article', { name: 'US and Canada' })).toContainText('Incomplete: 19 prices missing');
});

test('PLAN-4: the plan shows every stop, leg, date and total', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  const route = page.getByRole('list', { name: 'Route' });
  await expect(route.getByRole('listitem', { name: /^Stop / })).toHaveCount(8);
  await expect(route.getByRole('listitem', { name: /^Leg / })).toHaveCount(9);
  await expect(route.getByRole('listitem', { name: 'Stop 3, Salzburg' })).toContainText('18 May to 24 May');
  await expect(route.getByRole('listitem', { name: 'Leg 3, Krakow to Salzburg' })).toContainText('8 h 30 min · $50 each');
  const totals = page.getByRole('region', { name: 'Totals' });
  for (const text of ['$34,533.31', '$17,266.66', '$17,266.65', '31 nights', '71 h 5 min']) await expect(totals).toContainText(text);
});

test('VER-1: a draft survives a reload and shows changes the assistant makes', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await press(page, 'One night more in Krakow');
  await expect(page.getByLabel('Nights in Krakow')).toHaveText('4 nights');
  await page.reload();
  await expect(page.getByLabel('Nights in Krakow')).toHaveText('4 nights');
  const { options } = await app.get(`/api/trips/${id}`);
  await app.post('stop.update', { trip: id, option: 'A', revision: options[0].revision, stop: 3, nights: 8 }, 'assistant');
  await expect(page.getByLabel('Nights in Salzburg')).toHaveText('8 nights');
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText('by the assistant');
});

test('PLAN-6: going over the limit is shown and the plan can still be saved', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('trip.update', { trip: id, length_limit_nights: 30 });
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('1 night over');
  await press(page, 'One night more in Krakow');
  await press(page, 'Replace with this');
  await submit(page, 'Replace');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('2 nights over');
});

test('LIST-2: a stop shows planned days against nights in words, and the totals say how many are over', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('activity.add', { trip: id, option: 'A', revision: 0, stop: 2, name: 'Long walk', days: 4.5 });
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await expect(page.getByRole('listitem', { name: 'Stop 2, Krakow' })).toContainText('4.5 of 3 days planned, 1.5 days over');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('1 stop over on activities');
  await expect(page.getByRole('button', { name: 'Replace with this' })).toBeEnabled();
});

test('LIST-4: removing a stop says how many activities went with it, and undo brings them back', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  await app.post('activity.add', { trip: id, option: 'A', revision: 0, stop: 2, name: 'Salt mine' });
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await page.getByRole('button', { name: /^Krakow 15 May/ }).click();
  await press(page, 'Remove Krakow');
  await expect(page.getByText('Removed Krakow and its 1 activity. Undo brings them back.')).toBeVisible();
  await press(page, 'Undo');
  await expect(page.getByRole('listitem', { name: 'Stop 2, Krakow' })).toContainText('1 of 3 days planned');
});

test('LIST-6: compare lists activities under each place and marks the difference', async ({ page, app }) => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.post('activity.add', { trip: id, option: 'A', revision: 0, stop: 2, name: 'Salt mine' });
  await page.goto(`${app.url}/#/compare/${id}?v=A.2&v=A.draft`);
  const row = page.getByRole('row', { name: /Krakow, things to do/ });
  await expect(row).toContainText('Salt mine, 1 day');
  await expect(row).toContainText('Differs');
});
