/* eslint-disable @typescript-eslint/no-explicit-any */
// Photos in the plan (specs/0014). The source is a stand-in: no test here reaches the internet.
import { afterEach, expect, test, vi } from 'vitest';
import type { PhotoSource } from '../../src/server/photos/wikimedia.ts';
import { Unreachable, wikimedia } from '../../src/server/photos/wikimedia.ts';
import { ActionError } from '../../src/server/errors.ts';
import { europeV1, fixture, JPEG, picture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
afterEach(() => app.close());

/** Finds a photo for everything but "Rest day", and remembers what it was asked. */
function stand(over: Partial<PhotoSource> = {}) {
  const asked: string[] = [];
  const make = (name: string) => ({ mime: 'image/jpeg', data_base64: picture(name), credit: `Photo: ${name}, CC BY 4.0`, link: 'https://commons.wikimedia.org/wiki/File:A.jpg' });
  const source: PhotoSource = {
    find: async ({ name }) => { asked.push(name); return name === 'Rest day' ? null : make(name); },
    named: async (words) => (words === 'zzz' ? null : make(words)),
    search: async () => [],
    fromLink: async (link) => wikimedia({ fetch: async () => { throw new Error('offline'); } }).fromLink(link, 'activity'),
    ...over,
  };
  return { source, asked };
}
const start = async (source: PhotoSource | null) => { app = await startApp(undefined, { photos: source, photoRetry: 20 }); };
const plan = async (id: string, label = 'A') => (await app.option(id, label)).plan;
const item = async (id: string, stop: number, name: string, label = 'A') => (await plan(id, label)).stops[stop - 1].days?.list.find((a: any) => a.name === name);
const until = (check: () => Promise<unknown>) => vi.waitFor(async () => expect(await check()).toBeTruthy(), { timeout: 5000, interval: 10 });

test('PIC-2: photos are found in the background for what is added, without touching the plan', async () => {
  const { source, asked } = stand();
  await start(source);
  const id = await app.load(fixture('europe-2026.json'));
  await until(async () => (await plan(id)).stops.every((s: any) => s.photo));
  expect((await app.option(id)).has_draft).toBe(false);
  expect(asked.filter((n) => n === 'Salzburg')).toHaveLength(1);

  await app.edit(id, 'activity.add', { stop: 3, name: 'Hohensalzburg' });
  await app.edit(id, 'activity.add', { stop: 3, name: 'Rest day' });
  await until(async () => (await item(id, 3, 'Hohensalzburg')).photo);
  await until(async () => asked.includes('Rest day'));
  const option = await app.option(id);
  expect(option.changes.map((c: any) => c.summary)).toEqual(['Added Hohensalzburg at Salzburg', 'Added Rest day at Salzburg']);
  expect((await item(id, 3, 'Rest day')).photo).toBeNull();
  // Renamed, it is a different thing, so it is looked for again.
  await app.edit(id, 'activity.update', { stop: 3, activity: 1, name: 'Mirabell' });
  await until(async () => (await item(id, 3, 'Mirabell')).photo?.credit.includes('Mirabell'));
  // Undo brings the name back, and its photo is still there.
  await app.edit(id, 'draft.undo');
  expect((await item(id, 3, 'Hohensalzburg')).photo.credit).toContain('Hohensalzburg');
  expect(asked.filter((n) => n === 'Rest day')).toHaveLength(1);
});

test('PIC-2: when the source does not answer, adding still works and the photo comes later', async () => {
  let up = false;
  const { source } = stand();
  await start({ ...source, find: (s) => (up ? source.find(s) : Promise.reject(new Unreachable('Wikimedia is not answering'))) });
  const id = await app.load(europeV1());
  await app.edit(id, 'activity.add', { stop: 1, name: 'Castle' });
  expect((await item(id, 1, 'Castle')).photo).toBeNull();
  up = true;
  await until(async () => (await item(id, 1, 'Castle')).photo);
});

test('PIC-2: one name the source is too busy for does not hold up the others', async () => {
  const { source } = stand();
  await start({ ...source, find: (s) => (s.name === 'Castle' ? Promise.reject(new Unreachable('Wikimedia is busy')) : source.find(s)) });
  const id = await app.load(europeV1());
  await app.edit(id, 'activity.add', { stop: 1, name: 'Castle' });
  await app.edit(id, 'activity.add', { stop: 1, name: 'Lake' });
  await until(async () => (await item(id, 1, 'Lake')).photo && (await plan(id)).stops.every((s: any) => s.photo));
});

test('PIC-5: a chosen photo is shared by options, and kept through a rename and a move', async () => {
  await start(stand().source);
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 3, name: 'Fortress' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  await app.edit(id, 'activity.add', { stop: 3, name: 'Lake' });
  await app.edit(id, 'draft.save', { kind: 'option' });
  await app.act('activity.set_photo', { trip: id, place: 'salzburg', activity: 'fortress', search: 'Castle hill' });
  for (const label of ['A', 'B']) expect((await item(id, 3, 'Fortress', label)).photo).toMatchObject({ credit: 'Photo: Castle hill, CC BY 4.0', found: false });
  await app.edit(id, 'activity.update', { stop: 3, activity: 1, name: 'Old fortress' });
  expect((await item(id, 3, 'Old fortress')).photo.credit).toContain('Castle hill');
  await app.edit(id, 'activity.move', { stop: 3, activity: 1, to_stop: 2 });
  expect((await item(id, 2, 'Old fortress')).photo.credit).toContain('Castle hill');
});

test('PIC-4: a removed photo stays removed, and only a Commons file link is taken', async () => {
  const { source, asked } = stand();
  await start(source);
  const id = await app.load(fixture('europe-2026.json'));
  await until(async () => (await plan(id)).stops.every((s: any) => s.photo));
  await app.act('place.remove_photo', { trip: id, place: 'salzburg' });
  await app.edit(id, 'activity.add', { stop: 3, name: 'Lake' });
  await until(async () => (await item(id, 3, 'Lake')).photo);
  expect((await plan(id)).stops[2].photo).toBeNull();
  expect(asked.filter((n) => n === 'Salzburg')).toHaveLength(1);
  for (const link of ['https://example.com/a.jpg', 'https://commons.wikimedia.org/wiki/Salzburg', 'http://169.254.169.254/File:A.jpg']) {
    const { status, body } = await app.post('place.set_photo', { trip: id, place: 'salzburg', link });
    expect(status).toBe(400);
    expect(body.error).toContain('not a Wikimedia Commons file page');
  }
});

test('PIC-6: photos and credits come through export and import, on their own with no source', async () => {
  await start(null);
  const id = await app.load(fixture('europe-2026.json'));
  await app.act('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: JPEG, credit: 'Us' });
  await app.act('activity.set_photo', { trip: id, place: 'salzburg', activity: 'Lake', mime: 'image/jpeg', data_base64: JPEG });
  await app.act('place.remove_photo', { trip: id, place: 'krakow' });
  const file = await app.get(`/api/trips/${id}/export`);
  expect(file.places.find((p: any) => p.id === 'salzburg').photo).toEqual({ mime: 'image/jpeg', data_base64: JPEG, credit: 'Us' });
  expect(file.places.find((p: any) => p.id === 'krakow').photo).toBeNull();
  expect(file.activity_photos).toEqual([{ place: 'salzburg', activity: 'Lake', photo: { mime: 'image/jpeg', data_base64: JPEG } }]);
  const copy = await app.load(file);
  expect(await app.get(`/api/trips/${copy}/export`)).toEqual(file);
  const { url } = (await plan(copy)).stops[2].photo;
  const res = await fetch(app.url + url);
  expect(res.headers.get('content-type')).toBe('image/jpeg');
  expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(JPEG);
});

test('PIC-6: with looking up off nothing is asked for, and only a picture file is taken', async () => {
  await start(null);
  const outside = vi.spyOn(globalThis, 'fetch');
  const id = await app.load(fixture('europe-2026.json'));
  const refused = await app.post('place.set_photo', { trip: id, place: 'salzburg', search: 'Salzburg' });
  expect(refused.body.error).toContain('turned off');
  expect(outside.mock.calls.every(([url]) => String(url).startsWith(app.url))).toBe(true);
  outside.mockRestore();
  for (const [mime, bytes] of [['image/jpeg', '<svg onload="x">'], ['image/png', 'GIF89a'], ['image/svg+xml', '<svg/>']]) {
    const { status } = await app.post('place.set_photo', { trip: id, place: 'salzburg', mime, data_base64: Buffer.from(bytes).toString('base64') });
    expect(status, bytes).toBe(400);
  }
});

test('PIC-7: the assistant sets a photo with words, and is told when nothing fits', async () => {
  await start(stand().source);
  const id = await app.load(fixture('europe-2026.json'));
  const as = { actor: 'assistant' };
  await app.edit(id, 'activity.add', { stop: 3, name: 'See the game' }, as);
  await app.act('activity.set_photo', { trip: id, place: 'salzburg', activity: 'See the game', search: 'Red Bull Salzburg' }, as);
  expect((await item(id, 3, 'See the game')).photo.credit).toContain('Red Bull Salzburg');
  const { status, body } = await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: 'See the game', search: 'zzz' }, as);
  expect(status).toBe(404);
  expect(body.error).toBe('No photo was found for “zzz”. Try other words.');
  expect((await app.post('activity.set_photo', { trip: id, place: 'atlantis', activity: 'x', search: 'y' }, as)).body.error).toContain('There is no place atlantis');
});

test('AI-11: a photo the assistant replaces or removes can be put back', async () => {
  await start(stand().source);
  const id = await app.load(fixture('europe-2026.json'));
  const as = { actor: 'assistant' };
  const credits = async () => [(await plan(id)).stops[2].photo?.credit, (await item(id, 3, 'Lake')).photo?.credit];
  await app.edit(id, 'activity.add', { stop: 3, name: 'Lake' });
  await app.act('place.set_photo', { trip: id, place: 'salzburg', search: 'Mine' });
  await app.act('activity.set_photo', { trip: id, place: 'salzburg', activity: 'Lake', search: 'Mine too' });
  const before = await credits();
  await app.act('place.set_photo', { trip: id, place: 'salzburg', search: 'Other' }, as);
  await app.act('activity.remove_photo', { trip: id, place: 'salzburg', activity: 'Lake' }, as);
  expect(await credits()).toEqual(['Photo: Other, CC BY 4.0', undefined]);
  const kept = await app.get('/api/removed');
  expect(kept).toHaveLength(2);
  for (const { id: one } of kept) {
    const res = await fetch(`${app.url}/api/removed/${one}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(200);
  }
  expect(await credits()).toEqual(before);
});

test('PIC-3: a picture is only ever fetched from Wikimedia, with no word of who is asking', async () => {
  await start(null);
  const seen: [string, any][] = [];
  const page = { title: 'File:A.jpg', imageinfo: [{ url: 'https://evil.example/a.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg', mime: 'image/jpeg', width: 900, height: 600, extmetadata: { Artist: { value: '<a href="x">Ann &amp; Bo</a>' }, LicenseShortName: { value: 'CC BY 4.0' } } }] };
  const source = (url: string) => wikimedia({ fetch: async (at, init) => {
    seen.push([at, init]);
    return at.includes('/w/api.php') ? Response.json({ query: { pages: [{ ...page, imageinfo: [{ ...page.imageinfo[0], url }] }] } }) : new Response(Buffer.from(JPEG, 'base64'), { headers: { 'content-type': 'image/jpeg' } });
  } });
  await expect(source('https://evil.example/a.jpg').fromLink(page.imageinfo[0].descriptionurl, 'activity')).rejects.toThrow(ActionError);
  expect(seen.map(([u]) => new URL(u).hostname)).toEqual(['commons.wikimedia.org']);
  const photo = await source('https://thumb.wikimedia.org/a.jpg').fromLink(page.imageinfo[0].descriptionurl, 'activity');
  expect(photo).toMatchObject({ credit: 'Photo: Ann & Bo, CC BY 4.0, Wikimedia Commons', data_base64: JPEG });
  expect(seen[0][1].headers['user-agent']).toBe('HolidayPlanner/1.0 (self-hosted personal app)');
});
