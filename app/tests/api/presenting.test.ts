/* eslint-disable @typescript-eslint/no-explicit-any */
// The presenting port (specs/0009, SHOW-7).
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { changePresentCode, createPresentingApp, presentCode, tvCode } from '../../src/server/present-app.ts';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
let server: ReturnType<typeof createPresentingApp>;
let url: string;
const announced: string[] = [];
beforeAll(async () => {
  app = await startApp();
  server = createPresentingApp(app.store, { announce: (trip) => announced.push(trip), shows: app.server.shows });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await app.close();
});

const cookie = () => ({ cookie: `present=${presentCode(app.store)}` });
const status = async (path: string, init: RequestInit = {}) => (await fetch(url + path, { headers: cookie(), ...init })).status;
const post = (action: string, input: object) => status(`/api/actions/${action}`, { method: 'POST', headers: { ...cookie(), 'content-type': 'application/json' }, body: JSON.stringify({ input }) });

test('SHOW-7: every action but feedback, and every read but a presentation and its photos, is refused', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const before = await app.get(`/api/trips/${id}/export`);
  const actions = Object.keys(await app.get('/api/actions'));
  const names = actions.length && Number.isNaN(Number(actions[0])) ? actions : (await app.get('/api/actions')).map((a: any) => a.name);
  expect(names).toContain('trip.delete');
  for (const name of names.filter((n: string) => n !== 'feedback.add')) expect(await post(name, { trip: id }), name).toBe(403);
  for (const path of ['/api/trips', `/api/trips/${id}`, `/api/trips/${id}/export`, `/api/trips/${id}/compare?v=A.1&v=A.2`, `/api/versions/${id}.A.2`, `/api/versions/${id}.A.2/map`,
    '/api/places?q=Salzburg', '/api/events', '/api/actions', '/api/config', '/api/present', '/api/health', '/index.html', '/assets/../index.html']) {
    expect(await status(path), path).toBe(403);
  }
  expect(await status(`/api/trips/${id}/requests/r1`, { method: 'POST', headers: cookie() })).toBe(403);
  expect(await status(`/api/versions/${id}.A.2/story`)).toBe(200);
  expect(await status(`/api/versions/${id}.A.draft/story`)).not.toBe(200);
  expect(await app.get(`/api/trips/${id}/export`)).toEqual(before);

  const salzburg = before.places.find((p: any) => p.name === 'Salzburg').id;
  expect(await post('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'place', id: salzburg }, reaction: 'love' })).toBe(200);
  expect(announced).toContain(id);
});

test('SHOW-7: a request without the code, or with a replaced one, is refused', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const story = `/api/versions/${id}.A.2/story`;
  expect(await status(story, { headers: {} })).toBe(403);
  expect(await status('/', { headers: {} })).toBe(403);
  expect(await status('/?code=wrong', { headers: {} })).toBe(403);
  const old = presentCode(app.store);
  const linked = await fetch(`${url}/?code=${old}`);
  expect(linked.headers.get('set-cookie')).toContain(`present=${old}`);
  expect(linked.headers.get('set-cookie')).toContain('HttpOnly');
  const next = changePresentCode(app.store);
  expect(next).not.toBe(old);
  expect(await status(story, { headers: { cookie: `present=${old}` } })).toBe(403);
  expect(await status(`/?code=${old}`, { headers: {} })).toBe(403);
  expect(await status(story)).toBe(200);
});

test('SHOW-7: by default both ports stay on this computer, and sharing opens only the presenting one', () => {
  const compose = readFileSync(new URL('../../../docker-compose.yml', import.meta.url), 'utf8');
  const appService = compose.slice(compose.indexOf('\n  app:'), compose.indexOf('\n  reader:'));
  const published = [...appService.matchAll(/^ {6}- "(.+)"$/gm)].map((m) => m[1]);
  const resolved = (env: Record<string, string>) => published.map((p) => p.replace(/\$\{(\w+):-([^}]*)\}/g, (_, name, value) => env[name] ?? value));
  expect(resolved({})).toEqual(['127.0.0.1:8080:8080', '127.0.0.1:8081:8081']);
  expect(resolved({ PRESENT_BIND: '192.168.1.9' })).toEqual(['127.0.0.1:8080:8080', '192.168.1.9:8081:8081']);
});

test('SHOW-7: the app gives the link only for an address on the home network', async () => {
  const sharing = await app.get('/api/present');
  expect(sharing).toMatchObject({ code: presentCode(app.store), address: null, port: 8081 });
  const replaced = await new Promise<number>((done) => {
    const req = request(`${app.url}/api/present/code`, { method: 'POST' }, (res) => done(res.statusCode!));
    req.end();
  });
  // Another website cannot send this without permission, as with the actions.
  expect(replaced).toBe(415);
});

test('SHOW-13: the short TV address can show a presentation and nothing else', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  expect(tvCode(app.store)).toMatch(/^[a-z2-9]{6}$/);
  const opened = await fetch(`${url}/tv/${tvCode(app.store).toUpperCase()}`);
  expect(opened.headers.get('set-cookie')).toContain(`tv=${tvCode(app.store)}`);
  const tv = { headers: { cookie: `tv=${tvCode(app.store)}` } };
  expect(await status(`/api/versions/${id}.A.2/story`, tv)).toBe(200);
  expect(await status('/api/show', tv)).toBe(200);
  expect(await status('/', tv)).toBe(403);
  expect(await status(`/api/trips/${id}`, tv)).toBe(403);
  for (const path of ['/api/show', '/api/actions/feedback.add']) {
    expect(await status(path, { method: 'POST', headers: { ...tv.headers, 'content-type': 'application/json' }, body: JSON.stringify({ show: null }) })).toBe(403);
  }
});

test('SHOW-12: the remote can only put a saved version on the TV', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const set = (show: object | null) => status('/api/show', { method: 'POST', headers: { ...cookie(), 'content-type': 'application/json' }, body: JSON.stringify({ show }) });
  const show = { version: `${id}.A.2`, others: [], costs: true, screen: 2, step: 0 };
  expect(await set(show)).toBe(200);
  expect(app.server.shows.state.show).toEqual(show);
  expect(await set({ ...show, version: `${id}.A.draft` })).not.toBe(200);
  expect(await set({ ...show, version: 'none.A.1' })).toBe(404);
  expect(await set({ ...show, screen: -1 })).toBe(400);
  expect(app.server.shows.state.show).toEqual(show);
  expect(await set(null)).toBe(200);
  expect(app.server.shows.state.show).toBeNull();
});

test('SHOW-13: guessing the short address is slowed down', async () => {
  let last = 0;
  for (let i = 0; i < 25; i += 1) last = await status('/tv/aaaaaa', { headers: {} });
  expect(last).toBe(429);
  expect(await status(`/tv/${tvCode(app.store)}`, { headers: {} })).toBe(429);
});
