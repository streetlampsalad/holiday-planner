/* eslint-disable @typescript-eslint/no-explicit-any */
// Photos in the plan (specs/0014). The source is a stand-in: no test here reaches the internet.
import { afterEach, expect, test, vi } from 'vitest';
import type { PhotoSource } from '../../src/server/photos/wikimedia.ts';
import { SearchBusy, Unreachable, wikimedia } from '../../src/server/photos/wikimedia.ts';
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
    larger: async () => [],
    fromLink: async (link) => wikimedia({ fetch: async () => { throw new Error('offline'); } }).fromLink(link),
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

test('PIC-11: a search that is too busy for some holds none of the others up', async () => {
  const { source } = stand();
  const prepared: string[] = [];
  // Waiting is far longer than this test may take, so the others are found before any wait.
  app = await startApp(undefined, { photoRetry: 60_000, photos: {
    ...source,
    prepare: async (subjects) => { prepared.push(...subjects.map((s) => s.name)); },
    find: (s) => (/Castle|Fort/.test(s.name) ? Promise.reject(new SearchBusy('Wikimedia’s search is busy')) : source.find(s)),
  } });
  const trip = europeV1();
  trip.options[0].versions[0].stops[0].activities = ['Castle', 'Fort', 'Lake'].map((name) => ({ name, days: 1 }));
  const id = await app.load(trip);
  await until(async () => (await item(id, 1, 'Lake')).photo && (await plan(id)).stops.every((s: any) => s.photo));
  expect((await item(id, 1, 'Castle')).photo).toBeNull();
  // Each was looked up with the others, once.
  expect(new Set(prepared).size).toBe(prepared.length);
});

test('PIC-10: a found activity photo that is only the place\'s own is looked for once more, and a chosen one is kept', async () => {
  const { source, asked } = stand();
  await start(null);
  const trip = fixture('europe-2026.json');
  const photo = (found: boolean) => ({ mime: 'image/jpeg', data_base64: JPEG, credit: 'The place', link: 'https://commons.wikimedia.org/wiki/File:Place.jpg', ...(found ? { found } : {}) });
  trip.places.find((p: any) => p.id === 'salzburg').photo = photo(true);
  trip.options[0].versions.at(-1).stops.find((s: any) => s.place === 'salzburg').activities = [{ name: 'Old town', days: 1 }, { name: 'New town', days: 1 }];
  trip.activity_photos = [{ place: 'salzburg', activity: 'Old town', photo: photo(true) }, { place: 'salzburg', activity: 'New town', photo: photo(false) }];
  await app.close();
  await start(source);
  const id = await app.load(trip);
  await until(async () => (await item(id, 3, 'Old town')).photo.credit.includes('Old town'));
  expect((await item(id, 3, 'New town')).photo.credit).toBe('The place');
  expect(asked.filter((n) => n === 'Old town')).toHaveLength(1);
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
  await expect(source('https://evil.example/a.jpg').fromLink(page.imageinfo[0].descriptionurl)).rejects.toThrow(ActionError);
  expect(seen.map(([u]) => new URL(u).hostname)).toEqual(['commons.wikimedia.org']);
  const photo = await source('https://thumb.wikimedia.org/a.jpg').fromLink(page.imageinfo[0].descriptionurl);
  expect(photo).toMatchObject({ credit: 'Photo: Ann & Bo, CC BY 4.0, Wikimedia Commons', data_base64: JPEG });
  expect(seen[0][1].headers['user-agent']).toBe('HolidayPlanner/1.0 (self-hosted personal app)');
});

/** The width a copy was made at is written after its picture. */
const copy = (width: number) => ({ width, bytes: Buffer.from(picture(`width ${width}`), 'base64') });
const served = async (path: string) => Buffer.from(await (await fetch(app.url + path)).arrayBuffer()).toString('latin1').match(/width \d+$/)?.[0] ?? 'small';

test('PIC-8: larger copies come after every missing photo, for a place and an activity, and the address gives the one that fits', async () => {
  const order: string[] = [];
  const { source } = stand();
  let larger = false;
  await start({
    ...source,
    find: async (s) => { order.push('find'); return { ...(await source.find(s))!, link: `https://commons.wikimedia.org/wiki/File:${s.name}.jpg` }; },
    larger: async () => {
      order.push('larger');
      if (!larger) throw new Unreachable('Wikimedia is busy');
      return [copy(1920), copy(3840)];
    },
  });
  const trip = fixture('europe-2026.json');
  const salzburg = trip.options[0].versions.at(-1).stops.find((s: any) => s.place === 'salzburg');
  salzburg.activities = [{ name: 'Lake & hills', days: 1 }];
  const id = await app.load(trip);
  const of = (query: string) => served(`/api/photos/${id}/salzburg?${query}`);
  await until(async () => order.includes('larger'));
  expect(order.lastIndexOf('find')).toBeLessThan(order.indexOf('larger'));
  expect(await Promise.all(['w=900', 'w=1920', 'w=3840', ''].map(of))).toEqual(['small', 'small', 'small', 'small']);

  larger = true;
  const activity = `activity=${encodeURIComponent('lake & Hills')}`;
  await until(async () => (await of('')) === 'width 3840' && (await of(activity)) === 'width 3840');
  for (const start of ['', `${activity}&`]) {
    expect(await Promise.all(['w=900', 'w=1920', 'w=3840', 'w=5000'].map((w) => of(start + w)))).toEqual(['small', 'width 1920', 'width 3840', 'width 3840']);
  }
  // The plan itself loads only the small one.
  const stop = (await plan(id)).stops.find((s: any) => s.place === 'salzburg');
  expect(await Promise.all([stop.photo.url, stop.days.list[0].photo.url].map(served))).toEqual(['small', 'small']);
  expect((await fetch(`${app.url}/api/photos/${id}/salzburg?activity=Nothing`)).status).toBe(404);

  // A trip file holds the small copy, and the others are fetched again.
  const file = await app.get(`/api/trips/${id}/export`);
  expect(JSON.stringify(file)).not.toContain('larger');
  const again = await app.load(file);
  await until(async () => (await served(`/api/photos/${again}/salzburg`)) === 'width 3840');
});

test('PIC-8: a photo from a file, and an original no wider than the small copy, are used at every size', async () => {
  await start({ ...stand().source, larger: async () => [] });
  const id = await app.load(fixture('europe-2026.json'));
  await app.act('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: picture('width 7') });
  expect(await served(`/api/photos/${id}/salzburg?w=3840`)).toBe('width 7');
  await until(async () => (await plan(id)).stops.every((s: any) => s.photo));
  expect((await fetch(`${app.url}/api/photos/${id}/krakow?w=3840`)).status).toBe(200);
});

test('PIC-8: Wikimedia is asked for its ready sizes, never one wider than the original, and a huge one is skipped', async () => {
  await start(null);
  const ask = async (original: number, bytes: (width: number) => number = () => 10) => {
    const widths: number[] = [];
    const source = wikimedia({ contact: 'test', fetch: async (at) => {
      const width = Number(new URL(at).searchParams.get('iiurlwidth'));
      if (!width) return new Response(Buffer.alloc(bytes(Number(at.match(/(\d+)$/)![1]))), { headers: { 'content-type': 'image/jpeg' } });
      widths.push(width);
      const info = { url: 'https://upload.wikimedia.org/a', thumburl: `https://thumb.wikimedia.org/${Math.min(width, original)}`, descriptionurl: '', mime: 'image/jpeg', width: original, height: 600 };
      return Response.json({ query: { pages: [{ title: 'File:A.jpg', imageinfo: [info] }] } });
    } });
    return [widths, (await source.larger('https://commons.wikimedia.org/wiki/File:A.jpg')).map((c) => c.width)];
  };
  expect(await ask(6000)).toEqual([[1920, 3840], [1920, 3840]]);
  expect(await ask(2600)).toEqual([[1920, 3840], [1920, 2600]]);
  expect(await ask(1600)).toEqual([[1920, 3840], [1600]]);
  expect(await ask(800)).toEqual([[1920], []]);
  expect(await ask(6000, (w) => (w === 3840 ? 21 * 1024 * 1024 : 10))).toEqual([[1920, 3840], [1920]]);
});
