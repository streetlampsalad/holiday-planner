/* eslint-disable @typescript-eslint/no-explicit-any */
// Each test gets its own server and empty database, and no request may leave the app (MAP-8).
import { expect, test as base, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const fixture = (file: string) => JSON.parse(readFileSync(new URL(`../../../specs/fixtures/${file}`, import.meta.url), 'utf8'));

export interface TestApp {
  url: string;
  /** The presenting port of the same app (SHOW-7). */
  presenting: string;
  load(file: string | object): Promise<string>;
  post(action: string, input: object, actor?: string): Promise<any>;
  get(path: string): Promise<any>;
}

let nextPort = 8300;

export const test = base.extend<{ basemap: string; rates: 'first' | 'second' | null; presentBind: string; app: TestApp; outside: string[] }>({
  basemap: 'outline',
  /** Which made-up exchange rates the app gets when it starts. Without them its source does not answer. */
  rates: null,
  presentBind: '',
  app: async ({ basemap, rates, presentBind }, use) => {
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
    const server: ChildProcess = spawn(process.execPath, ['src/server/main.ts'], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_FILE: join(dir, 'test.db'), BASEMAP_STYLE_URL: basemap, RATES_URL: `http://127.0.0.1:${(source.address() as AddressInfo).port}/rates`, NODE_NO_WARNINGS: '1', PRESENT_LISTEN: String(presentPort), PRESENT_PORT: String(presentPort), PRESENT_BIND: presentBind },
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
export { expect };
