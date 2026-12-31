// Estimates on the plan screen (specs/0012).
import { expect, test } from './fixtures.ts';

const KRAKOW = { name: 'Krakow', lat: 50.06, lon: 19.94 };

test('EST-2, EST-5: a style and a step each take one press, and an estimate says what it is based on', async ({ page, app }) => {
  const { trip } = await app.post('trip.create', { name: 'New' });
  await app.post('stop.add', { trip, option: 'A', revision: 0, place: KRAKOW });
  await page.goto(`${app.url}/#/plan/${trip}/A`);
  const stop = page.getByRole('listitem', { name: 'Stop 1, Krakow' });
  const spend = stop.getByRole('group', { name: 'Daily spend in Krakow' });
  const style = (name: string) => spend.getByRole('button', { name, exact: true });
  await expect(stop.getByText('~$150/day')).toBeVisible();
  await stop.getByRole('button', { name: /^Krakow/ }).click();
  await expect(spend.getByText('~$150 a day each')).toBeVisible();
  await expect(page.getByText('~ 2 estimates')).toBeVisible();

  await style('Eating out').click();
  await expect(spend.getByText('~$230 a day each')).toBeVisible();
  await expect(style('Eating out')).toHaveAttribute('aria-pressed', 'true');
  await expect(stop.getByText(/^Eating out, from Australian Taxation Office travel rates, 2026-27: Poland/)).toBeVisible();
  await expect(stop.getByText(/scaled from meal rates/)).toBeVisible();

  await style('One meal out').click();
  await expect(spend.getByText('~$150 a day each')).toBeVisible();
  await page.getByRole('button', { name: 'Spend more a day in Krakow' }).click();
  // The user's own figure now: no mark, and the style stays as a label.
  await expect(spend.getByText('$160 a day each', { exact: true })).toBeVisible();
  await expect(style('One meal out')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('~ 1 estimate', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Spend less a day in Krakow' }).click();
  await expect(spend.getByText('$150 a day each', { exact: true })).toBeVisible();
});

test('EST-3: one press fills what is missing, with nothing asked of the internet', async ({ page, app }) => {
  const trip = await app.load('us-canada.json');
  await page.goto(`${app.url}/#/plan/${trip}/A`);
  const fill = page.getByRole('button', { name: "Estimate what's missing" });
  await fill.click();
  await expect(fill).toHaveCount(0);
  await expect(page.getByText(/~\$\d+\/day/)).toHaveCount(await page.locator('[data-testid^="stop-"]').count());
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(fill).toBeVisible();
});
