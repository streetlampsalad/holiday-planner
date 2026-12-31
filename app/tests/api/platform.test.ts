import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Store } from '../../src/server/store.ts';
import { newTrip } from '../../src/server/actions/trip.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());
const root = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');

test('PLAT-1: the health address answers 200, with no account or key', async () => {
  expect((await fetch(`${app.url}/api/health`)).status).toBe(200);
});

test('PLAT-2: a trip is still there after the database is closed and opened again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hp-'));
  const file = join(dir, 'data.db');
  const first = new Store(file);
  first.put(newTrip('t1', 'Kept'));
  first.close();
  const second = new Store(file);
  expect(second.get('t1')?.name).toBe('Kept');
  second.close();
  rmSync(dir, { recursive: true });
});

test('PLAT-2: published ports are bound to this computer only, and exports are not committed', () => {
  const published = [...root('docker-compose.yml').matchAll(/^\s+ports:\n((?:\s+- .*\n)+)/gm)]
    .flatMap((block) => block[1].trim().split('\n').map((line) => line.trim().replace(/^- "|"$/g, '')))
    // With default settings: nothing set, so each ${NAME:-value} is its value.
    .map((port) => port.replace(/\$\{\w+:-([^}]*)\}/g, '$1'));
  expect(published.length).toBeGreaterThan(0);
  for (const port of published) expect(port).toMatch(/^127\.0\.0\.1:/);
  const ignored = root('.gitignore').split('\n');
  expect(ignored).toContain('data/');
  expect(ignored).toContain('*.trip.json');
});

test('PLAT-2: a page under another name cannot read the app', async () => {
  const { request } = await import('node:http');
  const status = await new Promise((done) => request(`${app.url}/api/trips`, { headers: { host: 'example.com' } }, (res) => done(res.statusCode)).end());
  expect(status).toBe(403);
});

test('PLAT-4: tests run on an empty database of their own', async () => {
  const other = await startApp();
  expect(await other.get('/api/trips')).toEqual([]);
  await other.close();
});
