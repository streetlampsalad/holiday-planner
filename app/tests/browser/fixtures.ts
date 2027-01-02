/* eslint-disable @typescript-eslint/no-explicit-any */
// Each test gets its own server and empty database, and no request may leave the app (MAP-8).
import { expect, test as base, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { picture } from '../fixtures.ts';

export const fixture = (file: string) => JSON.parse(readFileSync(new URL(`../../../specs/fixtures/${file}`, import.meta.url), 'utf8'));

/** A made-up trip from Melbourne round four places in Japan and home again (SHOW-3). */
export function japanTrip() {
  const trip = fixture('europe-2026.json');
  const places: [string, string, number, number][] = [
    ['melbourne', 'Melbourne', -37.81, 144.96], ['tokyo', 'Tokyo', 35.68, 139.69], ['kyoto', 'Kyoto', 35.01, 135.77],
    ['osaka', 'Osaka', 34.69, 135.5], ['hiroshima', 'Hiroshima', 34.39, 132.46],
  ];
  const leg = (from: string, to: string, mode: string) => ({ transit_nights: 0, duration_minutes: mode === 'flight' ? 600 : 90, price_per_person: 100, segments: [{ mode, from, to }] });
  const version = {
    ...trip.options[0].versions[0], number: 1, tickets: [], cost_items: [],
    stops: [['tokyo', 4], ['kyoto', 3], ['osaka', 2], ['hiroshima', 2]].map(([place, nights]) => ({ place, nights, nightly_rate: 200 })),
    legs: [leg('melbourne', 'tokyo', 'flight'), leg('tokyo', 'kyoto', 'train'), leg('kyoto', 'osaka', 'train'), leg('osaka', 'hiroshima', 'train'), leg('hiroshima', 'melbourne', 'flight')],
  };
  return { ...trip, name: 'Japan', home: 'melbourne', places: places.map(([id, name, lat, lon]) => ({ id, name, lat, lon })), options: [{ label: 'A', name: 'Japan', versions: [version] }] };
}

export interface TestApp {
  url: string;
  /** The presenting port of the same app (SHOW-7). */
  presenting: string;
  load(file: string | object): Promise<string>;
  post(action: string, input: object, actor?: string): Promise<any>;
  get(path: string): Promise<any>;
}

let nextPort = 8300;

/** Answers as Wikimedia does, for whatever is asked: each search finds an article and pictures of that name. */
function photoStandIn() {
  const state = { up: true, asked: [] as string[] };
  const file = (name: string) => ({
    title: `File:${name}.jpg`,
    imageinfo: [{
      url: `https://upload.wikimedia.org/${encodeURIComponent(name)}.jpg`, thumburl: `https://thumb.wikimedia.org/${encodeURIComponent(name)}.jpg`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(name)}.jpg`,
      mime: 'image/jpeg', width: 1600, height: 1000, extmetadata: { Artist: { value: 'Ann Example' }, LicenseShortName: { value: 'CC BY 4.0' } },
    }],
  });
  const server = createServer((req, res) => {
    if (!state.up) return void res.writeHead(503).end();
    const url = new URL(req.url!, 'http://x');
    const ask = (key: string) => url.searchParams.get(key) ?? '';
    if (!url.pathname.endsWith('/w/api.php')) {
      const name = decodeURIComponent(url.pathname.split('/').at(-1)!);
      return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(Buffer.from(picture(name), 'base64'));
    }
    const text = ask('gsrsearch').replace(' filetype:bitmap', '');
    state.asked.push(text || ask('titles'));
    const pages = ask('titles') ? [file(ask('titles').replace(/^File:|\.jpg$/g, ''))]
      : ask('gsrnamespace') === '6' ? [1, 2, 3].map((n) => ({ index: n, ...file(`${text} ${n}`) }))
        : /nothing/i.test(text) ? [] : [{ index: 1, title: text, pageimage: `${text}.jpg` }];
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ query: { pages } }));
  });
  return Object.assign(state, { server });
}

export const test = base.extend<{ photoSource: ReturnType<typeof photoStandIn> | null; basemap: string; rates: 'first' | 'second' | null; presentBind: string; restMs: string; recorder: string; reader: string; app: TestApp; outside: string[] }>({
  // Off unless a test is about photos.
  photoSource: null,
  basemap: 'outline',
  /** Which made-up exchange rates the app gets when it starts. Without them its source does not answer. */
  rates: null,
  presentBind: '',
  /** How long the TV page waits before going black, when a test is about that. */
  restMs: '',
  /** Where videos are made, when a test is about playing them. */
  recorder: '',
  /** Where share links are read, when a test is about what comes back. */
  reader: '',
  app: async ({ basemap, rates, presentBind, restMs, recorder, reader, photoSource }, use) => {
    const answer = rates && fixture('three-countries.rates.json')[rates];
    const source = createServer((_req, res) => {
      res.statusCode = answer ? 200 : 503;
      res.end(JSON.stringify(answer));
    });
    await new Promise<void>((done) => source.listen(0, '127.0.0.1', done));
    const dir = mkdtempSync(join(tmpdir(), 'hp-browser-'));
    const port = (nextPort += 1) + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 100;
    const url = `http://127.0.0.1:${port}`;
    const presentPort = port + 500;
    if (photoSource) await new Promise<void>((done) => photoSource.server.listen(0, '127.0.0.1', done));
    const photos: Record<string, string> = photoSource
      ? { PHOTO_STAND_IN: `http://127.0.0.1:${(photoSource.server.address() as AddressInfo).port}`, PHOTO_CONTACT: 'test', PHOTO_RETRY_MS: '100' }
      : { PHOTO_LOOKUP: 'off' };
    const server: ChildProcess = spawn(process.execPath, ['src/server/main.ts'], {
      env: { ...process.env, ...photos, PORT: String(port), HOST: '127.0.0.1', DATA_FILE: join(dir, 'test.db'), BASEMAP_STYLE_URL: basemap, RATES_URL: `http://127.0.0.1:${(source.address() as AddressInfo).port}/rates`, NODE_NO_WARNINGS: '1', PRESENT_LISTEN: String(presentPort), PRESENT_PORT: String(presentPort), PRESENT_BIND: presentBind, TV_REST_MS: restMs, RECORDER_URL: recorder, RECORDER_APP_URL: '', READER_URL: reader },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await expect.poll(async () => fetch(`${url}/api/health`).then((r) => r.status, () => 0)).toBe(200);
    const post = async (action: string, input: object, actor?: string) => {
      const res = await fetch(`${url}/api/actions/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input, actor }) });
      const body = await res.json();
      expect(body.error).toBeUndefined();
      return body;
    };
    await use({
      url,
      presenting: `http://127.0.0.1:${presentPort}`,
      post,
      get: async (path) => (await fetch(url + path)).json(),
      load: async (file) => (await post('trip.create', { data: typeof file === 'string' ? fixture(file) : file })).trip,
    });
    server.kill();
    photoSource?.server.close();
    source.close();
    rmSync(dir, { recursive: true, force: true });
  },
  outside: [async ({ page, app }, use) => {
    const outside: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(app.url) && !/^(data|blob):/.test(r.url())) outside.push(r.url());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await use(outside);
    expect(outside, 'requests outside the app').toEqual([]);
    expect(errors, 'errors on the page').toEqual([]);
  }, { auto: true }],
});

export const pin = (page: Page, place: string) => page.locator(`[data-testid="map"] .hp-map-label[data-place="${place}"]`);
export { expect, photoStandIn };
