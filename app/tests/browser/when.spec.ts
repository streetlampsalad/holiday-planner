/* eslint-disable @typescript-eslint/no-explicit-any */
// The when-to-go screens (specs/0011), with the made-up conditions of the fixtures.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { europeWhen } from '../fixtures.ts';
import { expect, test } from './fixtures.ts';

const open = async (page: Page, url: string, hash: string) => {
  await page.goto(`${url}/#/${hash}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};
const sound = async (page: Page, where: string) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), where).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${where}.png`, fullPage: true });
};

test('WHEN-9: two dates side by side show each one\'s lists, and either can be used', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `plan/${id}/A`);
  await page.getByRole('link', { name: 'When to go' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('When to go');
  for (const date of ['2027-05-14', '2027-09-10']) {
    // The plan's own date is shown until another is chosen.
    await page.getByLabel('Leaving on').fill(date);
    await page.getByRole('button', { name: /^(Compare|Show)$/ }).click();
  }
  await page.getByRole('button', { name: /^Remove .*2026$/ }).click();
  const table = page.getByRole('table', { name: 'Dates compared' });
  const row = (name: string) => table.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  await expect(row('For').getByRole('cell').first()).toContainText('Cinque Terre: 3 nights, ideal weather');
  await expect(row('Against').getByRole('cell').nth(1)).toContainText('Made-up works at the old town');
  await expect(row('Flights, each').getByRole('cell').first()).toContainText('5,500');
  await sound(page, 'when-dates');
  await table.getByRole('button', { name: 'Use this date' }).nth(1).click();
  await expect(page.getByText('now leaves on 10 Sept 2027')).toBeVisible();
  expect((await app.get(`/api/trips/${id}`)).options[0]).toMatchObject({ has_draft: true, plan: { summary: { stops: expect.arrayContaining([expect.objectContaining({ arrive: '2027-09-11' })]) } } });
});

test('WHEN-12: a stop opens to its days, with what is on each', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `when/${id}/A?d=2027-05-14`);
  const cell = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Cinque Terre' }) });
  await cell.getByText('Day by day').click();
  await expect(cell.getByRole('listitem').filter({ hasText: 'Tue 25 May' })).toContainText('Made-up cruise day');
  await expect(cell.getByRole('listitem').filter({ hasText: 'Wed 26 May' })).not.toContainText('cruise');
});

test('WHEN-10: the year is a grid of the stops against twelve months, told apart by words', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `when/${id}/A?tab=year&d=2027-05-14`);
  await page.getByRole('button', { name: 'Year after' }).click();
  const table = page.getByRole('table', { name: 'Departure months of 2027' });
  await expect(table.getByRole('columnheader')).toHaveCount(13);
  const salzburg = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Salzburg' }) });
  await expect(salzburg.getByRole('cell').nth(4)).toContainText('Poor');
  await sound(page, 'when-year');
});

test('WHEN-5: a date is added and removed by hand, and a wanted event lists the dates that reach it', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `when/${id}/A?tab=events`);
  await expect(page.getByRole('region', { name: 'Made-up river race' }).getByRole('button')).toHaveCount(7);
  await page.getByRole('button', { name: 'Add a date' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Made-up lantern night');
  await dialog.getByLabel('First day').fill('2027-05-16');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('region', { name: 'Dates', exact: true })).toContainText('Made-up lantern night');
  await sound(page, 'when-events');
  await page.getByRole('button', { name: 'Remove Made-up lantern night' }).click();
  await expect(page.getByRole('region', { name: 'Dates', exact: true })).not.toContainText('lantern');
});

test('WHEN-2: a month is filled in by hand, and its level follows', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `when/${id}/A?tab=places`);
  await page.getByText('Rhodes', { exact: true }).click();
  await page.getByRole('button', { name: 'Change Rhodes in January' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Average high, °C').fill('15');
  await dialog.getByLabel('Wet days (5 mm or more)').fill('6');
  await dialog.getByLabel('Crowds').selectOption('quiet');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const january = page.getByRole('table', { name: 'Rhodes by month' }).getByRole('row').nth(1);
  await expect(january).toContainText('Fair');
  await expect(january).toContainText('Quiet');
  await sound(page, 'when-places');
});

test('WHEN-14: comparing two versions shows when each leaves, with what is for and against', async ({ page, app }) => {
  const id = await app.load(europeWhen());
  await open(page, app.url, `compare/${id}?v=A.1&v=A.2`);
  await expect(page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Leaving' }) })).toContainText('14 May 2026');
});
