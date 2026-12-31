// The two pages of the switching test, in a real browser. The test browser cannot play H.264, so it
// is handed a tiny video of its own kind in place of each screen.
import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { expect, test } from '@playwright/test';
import { phonePage, tvPage } from '../../src/cast/switch-pages.ts';

const video = readFileSync(new URL('../fixtures/tiny.webm', import.meta.url));

async function standIn() {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  let screen = 1;
  let line: ServerResponse | undefined;
  const server = createServer((req, res) => {
    const path = req.url ?? '';
    if (path === '/t/abc') return res.writeHead(200, { 'content-type': 'text/html' }).end(phonePage());
    if (path === '/t/abc/tv') return res.writeHead(200, { 'content-type': 'text/html' }).end(tvPage());
    if (path.endsWith('.mp4')) return res.writeHead(200, { 'content-type': 'video/webm' }).end(video);
    if (path === '/t/abc/events') {
      line = res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.flushHeaders();
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (req.method === 'POST') posts.push({ path, body: JSON.parse(body) as Record<string, unknown> });
      if (path === '/t/abc/move') screen += (JSON.parse(body) as { by: number }).by;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ way: 1, screen, screens: 4, took: '0.4', busy: false }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}/t/abc`,
    posts,
    want: (seq: number, at: number) => line!.write(`data: ${JSON.stringify({ seq, screen: at, screens: 4 })}\n\n`),
    waiting: () => !!line,
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

test('SHOW-17: the TV page shows each screen asked for, and says when it has', async ({ page }) => {
  const stand = await standIn();
  try {
    await page.goto(`${stand.url}/tv`);
    await expect.poll(stand.waiting).toBe(true);
    // Forward, forward again, and back, which was not the screen got ready.
    for (const [i, screen] of [1, 2, 3, 1].entries()) {
      stand.want(i + 1, screen);
      await expect.poll(() => stand.posts.map((p) => p.body.seq)).toContain(i + 1);
      const front = await page.evaluate(() => [...document.querySelectorAll('video')].find((v) => v.style.zIndex === '2')!.getAttribute('src'));
      expect(front).toBe(`/t/abc/screen-${screen}.mp4`);
    }
    expect(stand.posts.every((p) => p.body.width === 64 && !p.body.error)).toBe(true);
  } finally {
    stand.close();
  }
});

test("SHOW-17: the phone's buttons move and change the way", async ({ page }) => {
  const stand = await standIn();
  try {
    await page.goto(stand.url);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('status')).toHaveText('Screen 2 of 4. The last move took 0.4 s.');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('status')).toContainText('Screen 1 of 4');
    await page.getByRole('button', { name: 'Way 2: own page' }).click();
    await expect.poll(() => stand.posts.map((p) => [p.path, p.body])).toEqual([['/t/abc/move', { by: 1 }], ['/t/abc/move', { by: -1 }], ['/t/abc/way', { way: 2 }]]);
  } finally {
    stand.close();
  }
});
