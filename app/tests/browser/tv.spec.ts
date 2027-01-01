// The TV page in the TV's own engine, with a phone as its remote (specs/0009, SHOW-12 and SHOW-13).
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { MOVING_MS } from '../../src/present/steps.ts';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test, type TestApp } from './fixtures.ts';
import { openTv } from './tv-engine.ts';

test.use({ presentBind: '192.168.1.9', launchOptions: { args: [] } });

const text = (tv: Awaited<ReturnType<typeof openTv>>, selector: string) =>
  tv.evaluate<string>(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`);
const onTv = (tv: Awaited<ReturnType<typeof openTv>>) => tv.evaluate<string>(`(document.querySelector('[data-screen]') || document.body).getAttribute('data-screen') + ':' + ((document.querySelector('.hp-story h1') || {}).textContent || '')`);

/** The app's Present dialog, opened to the addresses for other devices. */
async function addresses(page: Page, app: TestApp, id: string) {
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByText('Open on a phone, a TV or another device at home').click();
  const link = (await page.locator('a.present__link').getAttribute('href'))!.replace('192.168.1.9', '127.0.0.1');
  const tv = (await page.getByTestId('tv-address').textContent())!.replace('192.168.1.9', '127.0.0.1');
  return { link, tv };
}

test('SHOW-13: the TV address in one window and the remote in another step through a presentation, with no Cast device', async ({ page, app, context }) => {
  const id = await app.load('europe-2026.json');
  const { link, tv: address } = await addresses(page, app, id);
  const tv = await openTv();
  try {
    await tv.open(address);
    await expect.poll(() => text(tv, '.tv__message')).toContain('Show on the TV');

    const phone = await context.newPage();
    const errors: string[] = [];
    phone.on('pageerror', (e) => errors.push(e.message));
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(link);
    await phone.getByRole('button', { name: 'Show on the TV' }).click();
    const up = phone.getByTestId('remote-screen');
    await expect(up).toHaveText('Europe 2026');
    await expect.poll(() => onTv(tv)).toBe('cover:Europe 2026');
    await expect.poll(() => tv.evaluate('window.innerWidth')).toBe(1920);

    const next = phone.getByRole('button', { name: 'Next' });
    const seen: string[] = [];
    while (await next.isEnabled()) {
      await next.click();
      const title = (await up.textContent())!;
      // The heading on the TV is the screen's own, which the remote names too.
      await expect.poll(() => onTv(tv), { timeout: 1000, intervals: [50] }).toContain(`:${title}`);
      seen.push(title);
      if (title === 'The route') {
        const drawn = () => tv.evaluate<number>(`Object.keys([].slice.call(document.querySelectorAll('.hp-story__visual > svg g[data-leg]:not(.is-waiting)')).reduce(function (all, g) { all[g.getAttribute('data-leg')] = 1; return all; }, {})).length`);
        await expect.poll(drawn).toBe(0);
        await phone.getByRole('button', { name: 'Play the route' }).click();
        await expect.poll(drawn, { timeout: 20_000 }).toBe(9);
      }
    }
    expect(seen).toContain('Salzburg');
    expect(seen[seen.length - 1]).toBe('What do you think?');
    await phone.getByRole('button', { name: 'Back' }).click();
    await expect.poll(() => onTv(tv), { timeout: 1000, intervals: [50] }).toBe('numbers:In numbers');
    expect(errors).toEqual([]);
    expect(tv.errors).toEqual([]);
  } finally {
    await tv.close();
  }
});

test('SHOW-12: the remote keeps its place after a reload, takes a reaction, and stop clears the TV', async ({ page, app, context }) => {
  const id = await app.load('europe-2026.json');
  const { link, tv: address } = await addresses(page, app, id);
  const tv = await openTv();
  try {
    await tv.open(address);
    const phone = await context.newPage();
    await phone.goto(link);
    await phone.getByRole('button', { name: 'Show on the TV' }).click();
    const up = phone.getByTestId('remote-screen');
    await expect(up).toHaveText('Europe 2026');
    for (let i = 0; i < 40 && (await up.textContent()) !== 'Salzburg'; i += 1) await phone.getByRole('button', { name: 'Next' }).click();
    await expect.poll(() => onTv(tv)).toBe('stop:Salzburg');
    // The letters do not run together: this engine does that to variable fonts.
    await tv.evaluate('document.fonts.ready');
    const widthInEms = `(function () { var h = document.querySelector('.hp-story h1'); var r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().width / parseFloat(getComputedStyle(h).fontSize); })()`;
    await expect.poll(() => tv.evaluate(widthInEms)).toBeGreaterThan(3.5);

    await phone.reload();
    await expect(up).toHaveText('Salzburg');
    await expect.poll(() => onTv(tv)).toBe('stop:Salzburg');

    await phone.getByRole('button', { name: 'Love it' }).click();
    await expect(phone.getByRole('status')).toContainText('Saved for');
    expect((await app.get(`/api/trips/${id}`)).feedback).toMatchObject([{ reaction: 'love', version: `${id}.A.2` }]);
    // What was just said reaches the TV's wrap-up.
    for (let i = 0; i < 40 && (await up.textContent()) !== 'What do you think?'; i += 1) await phone.getByRole('button', { name: 'Next' }).click();
    await expect.poll(() => text(tv, '[data-screen="wrap_up"]')).toContain('Salzburg: Love it');

    await phone.getByRole('button', { name: 'Stop' }).click();
    await expect.poll(() => text(tv, '.tv__message')).toContain('Show on the TV');
    expect(tv.errors).toEqual([]);
  } finally {
    await tv.close();
  }
});

test('SHOW-12: this computer can be the remote too', async ({ page, app }) => {
  const id = await app.load('europe-2026.json');
  const { tv: address } = await addresses(page, app, id);
  const tv = await openTv();
  try {
    await tv.open(address);
    await page.getByRole('button', { name: "Use this computer as the TV's remote" }).click();
    await expect.poll(() => onTv(tv)).toBe('cover:Europe 2026');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => onTv(tv), { timeout: 1000, intervals: [50] }).toBe('route:The route');
    expect(tv.errors).toEqual([]);
  } finally {
    await tv.close();
  }
});

// Methods that arrived after Chromium 68. The TV only runs the code it is shown, so the whole bundle
// is read too, for what no test screen happens to reach.
const TOO_NEW = /\.(?:flat|flatMap|replaceChildren|replaceAll|matchAll|at|toSorted|toReversed|findLast|findLastIndex)\(|Object\.(?:fromEntries|hasOwn)\(|Promise\.(?:allSettled|any)\(|\b(?:globalThis|queueMicrotask|structuredClone)\b/g;

test('SHOW-12: a feature the TV\'s engine lacks is noticed', async () => {
  const assets = new URL('../../dist/web/tv-assets/', import.meta.url);
  const scripts = readdirSync(assets).filter((f) => f.endsWith('.js'));
  expect(scripts.length).toBeGreaterThan(0);
  for (const file of scripts) expect(readFileSync(new URL(file, assets), 'utf8').match(TOO_NEW) ?? [], file).toEqual([]);
  expect('[[1]].flat();x.replaceChildren()'.match(TOO_NEW)).toEqual(['.flat(', '.replaceChildren(']);

  // And the engine itself reports one.
  const tv = await openTv();
  try {
    await tv.open('data:text/html,<script>[[1]].flat()</script>');
    await expect.poll(() => tv.errors.join(' ')).toContain('flat is not a function');
  } finally {
    await tv.close();
  }
});

test('SHOW-19: the TV moves a step at a time, and next during a movement ends it', async ({ page, app, context }) => {
  const id = await app.load('europe-2026.json');
  const { link, tv: address } = await addresses(page, app, id);
  const tv = await openTv();
  try {
    await tv.open(address);
    const phone = await context.newPage();
    await phone.goto(link);
    await phone.getByRole('button', { name: 'Show on the TV' }).click();
    const up = phone.getByTestId('remote-screen');
    await expect(up).toHaveText('Europe 2026');
    const next = phone.getByRole('button', { name: 'Next' });
    for (let i = 0; i < 40 && (await up.textContent()) !== 'Salzburg'; i += 1) await next.click();
    await expect.poll(() => onTv(tv)).toBe('stop:Salzburg');
    const moving = () => tv.evaluate<boolean>(`document.querySelector('.hp-story').classList.contains('is-moving')`);
    const waiting = () => tv.evaluate<number>(`document.querySelectorAll('.hp-story [data-step].is-waiting').length`);
    await expect.poll(moving).toBe(false);
    expect(await waiting()).toBeGreaterThan(0);

    // The leg is drawn along its length on this engine too.
    await next.click();
    await expect.poll(() => tv.evaluate<number>(`document.querySelectorAll('.hp-story__pen').length`), { intervals: [20] }).toBeGreaterThan(0);
    await next.click();
    // The second press only ended the movement: the same screen, complete, with nothing left drawing.
    await expect.poll(moving, { timeout: 1000, intervals: [20] }).toBe(false);
    expect(await onTv(tv)).toBe('stop:Salzburg');
    expect(await waiting()).toBe(0);
    expect(await tv.evaluate<number>(`document.querySelectorAll('.hp-story mask, .hp-story [mask]').length`)).toBe(0);
    await next.click();
    await expect(up).toHaveText('Cinque Terre');
    expect(tv.errors).toEqual([]);
  } finally {
    await tv.close();
  }
});

test.describe('with 4K videos', () => {
  const clip = readFileSync(new URL('../fixtures/tiny.webm', import.meta.url));
  /** Stands in for the recorder, with a small video that this old engine can play. */
  const recorder = createServer((_req, res) => res.end(clip));
  test.beforeAll(async () => {
    await new Promise<void>((done) => recorder.listen(8198, '127.0.0.1', done));
  });
  test.afterAll(() => {
    recorder.closeAllConnections();
    recorder.close();
  });
  test.use({ recorder: 'http://127.0.0.1:8198' });

  test('SHOW-20: the TV\'s old browser plays the video of each step too', async ({ page, app, context }) => {
    const id = await app.load('europe-2026.json');
    const { link, tv: address } = await addresses(page, app, id);
    const tv = await openTv();
    try {
      await tv.open(address);
      const phone = await context.newPage();
      await phone.goto(link);
      await phone.getByRole('button', { name: 'Show on the TV' }).click();
      const ended = () => tv.evaluate<boolean>(`!!document.querySelector('video.is-up') && document.querySelector('video.is-up').ended`);
      const src = () => tv.evaluate<string>(`(document.querySelector('video.is-up') || { getAttribute: function () { return ''; } }).getAttribute('src')`);
      // A press during a movement only ends it (SHOW-19), and a step whose video is not made yet stays
      // the page, so each press waits for the TV to have fetched ahead, and then for the movement.
      const press = async () => {
        await expect.poll(() => tv.evaluate<boolean>(`!!document.querySelector('video[src]:not(.is-up)')`)).toBe(true);
        await phone.getByRole('button', { name: 'Next' }).click();
        await page.waitForTimeout(MOVING_MS);
      };
      await press();
      await expect.poll(ended).toBe(true);
      const first = await src();
      await press();
      await expect.poll(src).not.toBe(first);
      await expect.poll(ended).toBe(true);
      // The page under the video is the same step, drawn without movement.
      expect(await tv.evaluate<number>(`document.querySelectorAll('.hp-story').length`)).toBe(1);
      expect(await tv.evaluate<boolean>(`document.querySelector('.hp-story').classList.contains('is-moving')`)).toBe(false);
      expect(tv.errors).toEqual([]);
    } finally {
      await tv.close();
    }
  });
});

test.describe('with a TV that cannot play the 4K videos', () => {
  const clip = readFileSync(new URL('../fixtures/tiny.webm', import.meta.url));
  /** Stands in for the recorder: a 4K video that is no video at all, and a smaller one that plays. */
  const recorder = createServer((_req, res) => {
    res.writeHead(200, { 'x-hd-length': clip.length });
    res.end(Buffer.concat([Buffer.from('not a video'), clip]));
  });
  test.beforeAll(async () => {
    await new Promise<void>((done) => recorder.listen(8197, '127.0.0.1', done));
  });
  test.afterAll(() => {
    recorder.closeAllConnections();
    recorder.close();
  });
  test.use({ recorder: 'http://127.0.0.1:8197' });

  test('SHOW-20: it plays the 1080p copy, then and for the steps after', async ({ page, app, context }) => {
    const id = await app.load('europe-2026.json');
    const { link, tv: address } = await addresses(page, app, id);
    const tv = await openTv();
    try {
      await tv.open(address);
      const phone = await context.newPage();
      await phone.goto(link);
      await phone.getByRole('button', { name: 'Show on the TV' }).click();
      const up = () => tv.evaluate<string>(`(document.querySelector('video.is-up') || { getAttribute: function () { return ''; } }).getAttribute('src')`);
      const fetched = (ending: string) => tv.evaluate<boolean>(`!!document.querySelector('video[src$="${ending}"]:not(.is-up)')`);
      const press = async () => {
        await phone.getByRole('button', { name: 'Next' }).click();
        await page.waitForTimeout(MOVING_MS);
      };
      // The step after is fetched ahead once its video is made. Its 4K one will not play.
      await expect.poll(() => fetched('.mp4'), { timeout: 20_000 }).toBe(true);
      await press();
      await expect.poll(up).toContain('.hd.mp4');
      const first = await up();
      // From then on the smaller copy is what is fetched.
      await expect.poll(() => fetched('.hd.mp4')).toBe(true);
      await press();
      await expect.poll(up).not.toBe(first);
      expect(await up()).toContain('.hd.mp4');
    } finally {
      await tv.close();
    }
  });
});

/** The TV page in a browser that can be made to fetch slowly, up to the route screen. */
async function onTheRoute(page: Page, app: TestApp, context: BrowserContext, delay: number) {
  const id = await app.load('europe-2026.json');
  const { link, tv: address } = await addresses(page, app, id);
  const tv = await context.newPage();
  await tv.route('**/api/videos/**', async (route) => {
    await new Promise((done) => setTimeout(done, delay));
    await route.continue();
  });
  await tv.goto(address);
  const phone = await context.newPage();
  let messages = 0;
  phone.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/show')) messages += 1;
  });
  await phone.goto(link);
  await phone.getByRole('button', { name: 'Show on the TV' }).click();
  await expect(phone.getByTestId('remote-screen')).toHaveText('Europe 2026');
  await phone.getByRole('button', { name: 'Next' }).click();
  await expect(tv.locator('.hp-story:not(.is-before) h1')).toHaveText('The route');
  return { tv, phone, messages: () => messages };
}

/** Notes, as they happen, what the TV shows: a video's address, or how many legs the page has drawn. */
const watch = (tv: Page) => tv.evaluate(() => {
  const seen: string[] = [];
  (window as unknown as { seen: string[] }).seen = seen;
  window.setInterval(() => {
    const video = document.querySelector('video.is-up');
    const legs = new Set(Array.from(document.querySelectorAll('.hp-story:not(.is-before) .hp-story__visual > svg g[data-leg]:not(.is-waiting)'), (g) => g.getAttribute('data-leg')));
    const now = video ? video.getAttribute('src')! : `legs ${legs.size}`;
    if (seen[seen.length - 1] !== now) seen.push(now);
  }, 50);
});
const seenOn = (tv: Page) => tv.evaluate(() => (window as unknown as { seen: string[] }).seen);

test('SHOW-3: with no video of the route, the TV draws every leg in turn from one message', async ({ page, app, context }) => {
  const { tv, phone, messages } = await onTheRoute(page, app, context, 0);
  await watch(tv);
  const told = messages();
  await phone.getByRole('button', { name: 'Play the route' }).click();
  await expect.poll(async () => (await seenOn(tv)).at(-1), { timeout: 20_000 }).toBe('legs 9');
  expect(await seenOn(tv)).toEqual(Array.from({ length: 10 }, (_, i) => `legs ${i}`));
  expect(messages()).toBe(told + 1);
});

test.describe('with videos slow to reach the TV', () => {
  const clip = readFileSync(new URL('../fixtures/tiny.webm', import.meta.url));
  const recorder = createServer((_req, res) => res.end(clip));
  test.beforeAll(async () => {
    await new Promise<void>((done) => recorder.listen(8196, '127.0.0.1', done));
  });
  test.afterAll(() => {
    recorder.closeAllConnections();
    recorder.close();
  });
  test.use({ recorder: 'http://127.0.0.1:8196' });

  test('SHOW-3: playing the route brings up one video of the whole of it, from one message', async ({ page, app, context }) => {
    const { tv, phone, messages } = await onTheRoute(page, app, context, 1500);
    // Every video is made before the press.
    await expect.poll(async () => {
      const state = await (await tv.request.get(`${new URL(tv.url()).origin}/api/show`)).json() as { video?: string };
      return Boolean(state.video);
    }).toBe(true);
    await phone.waitForTimeout(3000);
    await watch(tv);
    const told = messages();
    const before = (await seenOn(tv)).length;
    await phone.getByRole('button', { name: 'Play the route' }).click();
    await phone.waitForTimeout(9000);
    const after = (await seenOn(tv)).slice(before).filter((what) => what.startsWith('/api/videos/'));
    expect(new Set(after).size).toBe(1);
    expect(messages()).toBe(told + 1);
  });
});
