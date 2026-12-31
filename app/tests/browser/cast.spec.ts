import { expect, test } from '@playwright/test';
import { testPageServer, type PageReport } from '../../src/cast/server.ts';

test('SHOW-14: the test page shows a changing clock, the screen size and the engine, and reports them', async ({ page }) => {
  const reports: PageReport[] = [];
  const server = testPageServer('abc123', 200, (report) => reports.push(report));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${address}/t/abc123`);
    await expect(page.getByText('Screen 1280 x 720')).toBeVisible();
    await expect(page.locator('#engine')).toContainText('Chrome/');
    await expect(page.locator('#clock')).toHaveText('00:00');
    await expect(page.locator('#clock')).toHaveText('00:02');
    expect(reports.length).toBeGreaterThan(3);
    expect(reports[0]).toMatchObject({ width: 1280, height: 720 });
    expect((await fetch(`${address}/t/wrong`)).status).toBe(404);
    expect((await fetch(`${address}/`)).status).toBe(404);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
