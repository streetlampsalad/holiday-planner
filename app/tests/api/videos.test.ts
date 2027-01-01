// The 4K videos of a presentation (specs/0009, SHOW-20): which are made, when, and what the TV and
// the remote are told. A stand-in makes them; tests/browser/record.spec.ts makes real ones.
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { stepsOf } from '../../src/present/steps.ts';
import type { Job } from '../../src/recorder/record.ts';
import { createRecorderServer } from '../../src/recorder/server.ts';
import { createPresentingApp, presentCode, tvCode } from '../../src/server/present-app.ts';
import { recorderAt } from '../../src/server/recorder.ts';
import type { ShowState } from '../../src/server/show.ts';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

const dir = mkdtempSync(join(tmpdir(), 'hp-videos-'));
const jobs: Job[] = [];
/** Held back, so that a video is not ready until a test says so. */
let held: (() => void)[] | null = null;
let app: App;
let presenting: ReturnType<typeof createPresentingApp>;
let url = '';
let id = '';

beforeAll(async () => {
  const record = async (job: Job) => {
    jobs.push(job);
    if (held) await new Promise<void>((done) => held!.push(done));
    return { video: Buffer.from(`video of screen ${job.screen}, step ${job.step}`), hd: Buffer.from(`smaller video of screen ${job.screen}, step ${job.step}`) };
  };
  app = await startApp(undefined, { videos: { record, dir, appUrl: 'http://app:8081', build: 'one' } });
  presenting = createPresentingApp(app.store, app.server);
  await new Promise<void>((done) => presenting.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(presenting.address() as AddressInfo).port}`;
  id = await app.load(fixture('europe-2026.json'));
});
afterAll(async () => {
  presenting.closeAllConnections();
  presenting.close();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

const phone = () => ({ cookie: `present=${presentCode(app.store)}`, 'content-type': 'application/json' });
const tv = () => ({ cookie: `tv=${tvCode(app.store)}` });
const show = async (screen: number, step: number, version = `${id}.A.2`) =>
  (await (await fetch(`${url}/api/show`, { method: 'POST', headers: phone(), body: JSON.stringify({ show: { version, others: [], costs: true, screen, step } }) })).json()) as ShowState;
const state = async () => (await (await fetch(`${url}/api/show`, { headers: tv() })).json()) as ShowState;
const videos = () => app.server.videos!;
const keys = (version: string) => videos().steps({ version, others: [], costs: true });

test('SHOW-20: every step of every screen gets a video, from the screen that is up onwards', async () => {
  const story = await app.get(`/api/versions/${id}.A.2/story`);
  const all = story.screens.flatMap((screen: Parameters<typeof stepsOf>[1], i: number) => Array.from({ length: stepsOf(story, screen) + 1 }, (_, step) => `${i}.${step}`));
  await show(3, 0);
  // And one more: the whole route being drawn (SHOW-3).
  await expect.poll(() => jobs.length).toBe(all.length + 1);
  expect(jobs.filter((j) => j.through)).toHaveLength(1);
  const made = jobs.filter((j) => !j.through).map((j) => `${j.screen}.${j.step}`);
  expect([...made].sort()).toEqual([...all].sort());
  expect(made[0]).toBe('3.0');
  expect(jobs[0].url).toBe(`http://app:8081/record?code=${presentCode(app.store)}#${id}.A.2?`);
  // And once made they are not made again.
  await show(0, 0);
  expect(jobs.length).toBe(all.length + 1);
});

test('SHOW-3: playing the route asks for the video of the whole of it, fetched ahead on arriving', async () => {
  const route = keys(`${id}.A.2`).find((s) => s.through)!;
  const address = `/api/videos/${route.key}.mp4`;
  expect((await show(route.screen, 0)).next).toBe(address);
  const played = (await (await fetch(`${url}/api/show`, { method: 'POST', headers: phone(), body: JSON.stringify({ show: { version: `${id}.A.2`, others: [], costs: true, screen: route.screen, step: route.step, play: { from: 0, count: 1 } } }) })).json()) as ShowState;
  expect(played.video).toBe(address);
  // Stepped to, the last leg is still a video of its own.
  expect((await show(route.screen, route.step)).video).not.toBe(address);
});

test('SHOW-20: the TV is given the video of its step and the next, and fetches it in pieces', async () => {
  const told = await show(3, 0);
  expect(told.live).toBeUndefined();
  expect(told.video).toMatch(/^\/api\/videos\/[0-9a-f]{32}\.mp4$/);
  expect(told.next).not.toBe(told.video);
  const piece = await fetch(url + told.video, { headers: { ...tv(), range: 'bytes=0-4' } });
  expect([piece.status, await piece.text()]).toEqual([206, 'video']);
  expect((await fetch(url + told.video)).status).toBe(403);
  expect((await fetch(`${url}/api/videos/..%2F..%2Fx.mp4`, { headers: tv() })).status).toBe(404);
});

test('SHOW-20: a change to what one screen says makes that screen\'s videos again, and leaves the others', async () => {
  const before = keys(`${id}.A.2`);
  await app.edit(id, 'activity.add', { stop: 2, name: 'A walk by the river' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const after = keys(`${id}.A.3`);
  const changed = new Set(after.filter((s) => !before.some((b) => b.key === s.key)).map((s) => s.screen));
  const story = await app.get(`/api/versions/${id}.A.3/story`);
  // Only the stop that gained the activity.
  expect(changed.size).toBe(1);
  expect(story.screens[[...changed][0]].activities.map((a: { name: string }) => a.name)).toContain('A walk by the river');
});

test('SHOW-20: with a video not ready, or one the TV cannot play, the TV draws the page and the remote is told', async () => {
  held = [];
  await app.post('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'trip' }, note: 'More days by the sea' });
  const wrapUp = keys(`${id}.A.2`).at(-1)!.screen;
  const told = await show(wrapUp, 0);
  expect(told).toMatchObject({ live: true });
  expect(told.video).toBeUndefined();
  // How many are ready: all but those of the screen whose words just changed.
  expect(told.ready!.of).toBe(keys(`${id}.A.2`).length);
  expect(told.ready!.made).toBeGreaterThan(0);
  expect(told.ready!.made).toBeLessThan(told.ready!.of);
  held.forEach((done) => done());
  held = null;
  await expect.poll(async () => (await state()).video).toBeTruthy();

  const { video } = await state();
  // Beside each is its 1920 by 1080 copy, for a screen that cannot play the 4K one.
  const small = await fetch(`${url}${video!.replace('.mp4', '.hd.mp4')}`, { headers: tv() });
  expect(await small.text()).toBe(`smaller video of screen ${wrapUp}, step 0`);
  const failed = await fetch(`${url}/api/show/failed`, { method: 'POST', headers: { ...tv(), 'content-type': 'application/json' }, body: JSON.stringify({ video }) });
  expect(failed.status).toBe(200);
  expect(await state()).toMatchObject({ live: true });
});

test('LOOK-3: a change of look or colour set makes every video again, and no version', async () => {
  const version = `${id}.A.2`;
  const first = keys(version).map((s) => s.key);
  const before = await app.get(`/api/trips/${id}/export`);
  for (const change of [{ look: 'trailer' }, { colours: 'blossom' }]) {
    const old = keys(version).map((s) => s.key);
    await app.post('trip.update', { trip: id, ...change });
    expect(keys(version).filter((s) => old.includes(s.key))).toEqual([]);
  }
  await app.post('trip.update', { trip: id, look: 'poster', colours: null });
  expect(keys(version).map((s) => s.key)).toEqual(first);
  expect((await app.get(`/api/trips/${id}/export`)).options[0].versions).toEqual(before.options[0].versions);
});

test('SHOW-20: the recorder hands back both sizes of a step', async () => {
  const both = { video: Buffer.from('the 4K one'), hd: Buffer.from('the smaller one') };
  const service = createRecorderServer(async () => both);
  await new Promise<void>((done) => service.listen(0, '127.0.0.1', done));
  try {
    const ask = recorderAt(`http://127.0.0.1:${(service.address() as AddressInfo).port}`);
    expect(await ask({ url: 'http://app/record', stamp: 'one', screen: 0, step: 0 })).toEqual(both);
  } finally {
    service.closeAllConnections();
    service.close();
  }
});
