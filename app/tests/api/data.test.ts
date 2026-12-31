/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { europeV1, fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());

for (const file of ['europe-2026.json', 'us-canada.json']) {
  test(`DATA-9: importing and exporting ${file} gives the same data`, async () => {
    const data = fixture(file);
    const id = await app.load(data);
    expect(await app.get(`/api/trips/${id}/export`)).toEqual(data);
    const again = await app.load(await app.get(`/api/trips/${id}/export`));
    expect(await app.get(`/api/trips/${again}/export`)).toEqual(data);
  });
}

test('DATA-9: a trip that has been worked on, or never saved, still exports and imports', async () => {
  const id = await app.load(europeV1());
  await app.edit(id, 'activity.add', { stop: 2, name: 'Salt mine', day: 2, link: 'https://example.com' });
  await app.edit(id, 'cost.add', { name: 'Show', amount: 30, currency: 'EUR', rate_to_trip_currency: 1.6, per_person: true, split_percent: [100, 0] });
  await app.edit(id, 'stop.note_add', { stop: 2, text: 'Note' }, { actor: 'assistant' });
  await app.edit(id, 'plan.set_daily_spend', { amount: 140 }, { actor: 'assistant', replace_typed: true });
  await app.edit(id, 'draft.save', { kind: 'option', reason: 'Try it' });
  await app.act('option.choose', { trip: id, option: 'B' });
  await app.act('place.set_photo', { trip: id, place: 'krakow', mime: 'image/png', data_base64: 'iVBORw0KGgo=', credit: 'Me' });
  await app.act('conversation.add', { trip: id, title: 'Chat', text: 'Hello' });
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'place', id: 'krakow' }, reaction: 'love' });
  const { trip: fresh } = await app.act('trip.create', { name: 'Blank' });
  for (const trip of [id, fresh]) {
    const exported = await app.get(`/api/trips/${trip}/export`);
    const copy = await app.load(exported);
    expect(await app.get(`/api/trips/${copy}/export`)).toEqual(exported);
    expect((await app.trip(copy)).options[0].plan).toBeDefined();
  }
});

test('DATA-9: an invalid file is refused, naming the first problem, and nothing is saved', async () => {
  const before = (await app.get('/api/trips')).length;
  const data = fixture('europe-2026.json');
  data.options[0].versions[0].legs.pop();
  const { status, body } = await app.post('trip.create', { data });
  expect(status).toBe(400);
  expect(body.error).toBe('The file is not a trip: options[0].versions[0].legs: there must be one more leg than stops');
  expect((await app.get('/api/trips')).length).toBe(before);
});

test('DATA-1: adding, moving and removing stops leaves exactly stops + 1 legs', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const count = async () => {
    const { plan } = await app.option(id);
    expect(plan.legs).toHaveLength(plan.stops.length + 1);
  };
  await app.edit(id, 'stop.add', { place: { name: 'Vienna', lat: 48.21, lon: 16.37 }, at: 3 });
  await count();
  await app.edit(id, 'stop.move', { from: 3, to: 5 });
  await count();
  await app.edit(id, 'stop.remove', { stop: 1 });
  await count();
});

test('DATA-8: editing a shortlisted option leaves saved versions unchanged', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const before = (await app.option(id)).versions.map((v: any) => v.summary.cost.total);
  const { shortlist } = await app.trip(id);
  for (const entry of shortlist) await app.act('transport.update', { trip: id, transport: entry.id, price_per_person: 999 });
  expect((await app.option(id)).versions.map((v: any) => v.summary.cost.total)).toEqual(before);
});

test('DATA-8: home and currency cannot change once a version is saved', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  expect((await app.post('trip.update', { trip: id, home: 'krakow' })).body.error).toBe('Home cannot change once a version is saved');
  expect((await app.post('trip.update', { trip: id, currency: 'EUR' })).body.error).toBe('Currency cannot change once a version is saved');
});

test('DATA-10: an assistant figure with no link is an estimate until a person confirms it', async () => {
  const id = await app.load(europeV1());
  await app.edit(id, 'stop.update', { stop: 2, nightly_rate: 210 }, { actor: 'assistant', replace_typed: true });
  let { plan } = await app.option(id);
  expect(plan.stops[1].provenance.nightly_rate).toEqual({ basis: 'estimate' });
  expect(plan.summary.estimates).toBe(1);
  await app.edit(id, 'stop.update', { stop: 2, nightly_rate: 210 });
  ({ plan } = await app.option(id));
  expect(plan.summary.estimates).toBe(0);
});

test('DATA-10: a source and date on a transport option survive export and import', async () => {
  const id = await app.load(europeV1());
  await app.act('transport.add', {
    trip: id, duration_minutes: 300, price_per_person: 60, source: 'https://example.com/fares', checked_on: '2026-01-02',
    segments: [{ mode: 'bus', from: 'krakow', to: 'salzburg' }],
  });
  const exported = await app.get(`/api/trips/${id}/export`);
  expect(exported.shortlist[0].provenance.price_per_person).toEqual({ source: 'https://example.com/fares', checked_on: '2026-01-02' });
  const copy = await app.load(exported);
  expect((await app.trip(copy)).shortlist.some((o: any) => o.provenance?.price_per_person?.source === 'https://example.com/fares')).toBe(true);
});

test('DATA-11: a stop note stays on its stop when moved, saved, exported and imported', async () => {
  const id = await app.load(europeV1());
  await app.edit(id, 'stop.note_add', { stop: 3, text: 'Book the castle tour https://example.com' });
  await app.edit(id, 'stop.move', { from: 3, to: 4 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const copy = await app.load(await app.get(`/api/trips/${id}/export`));
  const stop = (await app.option(copy)).plan.stops[3];
  expect(stop.place).toBe('salzburg');
  expect(stop.notes).toEqual([{ text: 'Book the castle tour https://example.com', author: 'user' }]);
  await app.act('note.add', { trip: id, text: 'Trip note' }, { actor: 'assistant' });
  expect((await app.trip(id)).notes).toEqual([{ text: 'Trip note', author: 'assistant' }]);
});
