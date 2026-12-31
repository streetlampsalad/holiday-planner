/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { europeV1, fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());
const europe = () => app.load(fixture('europe-2026.json'));

test('PLAN-1: the trip list shows each trip with its options, nights away and total', async () => {
  const own = await startApp();
  await own.load(fixture('europe-2026.json'));
  await own.load(fixture('us-canada.json'));
  const list = await own.get('/api/trips');
  expect(list.map((t: any) => [t.name, t.options.length, t.options[0].nights_away, t.options[0].total, t.options[0].missing_prices])).toEqual([
    ['Europe 2026', 1, 31, '34533.31', 0],
    ['US and Canada', 1, 28, '0.00', 19],
  ]);
  await own.close();
});

test('PLAN-2: a trip made with only a name can be opened and given its first stop', async () => {
  const { trip: id } = await app.act('trip.create', { name: 'Japan' });
  expect(await app.trip(id)).toMatchObject({ currency: 'AUD', travellers: ['Traveller A', 'Traveller B'], home: null });
  await app.edit(id, 'stop.add', { place: { name: 'Tokyo', lat: 35.68, lon: 139.69 }, nights: 5 });
  expect((await app.option(id)).plan.summary.nights_in_places).toBe(5);
});

test('PLAN-2: an archived trip leaves the list and comes back unchanged; a deleted one is gone', async () => {
  const id = await europe();
  const before = await app.get(`/api/trips/${id}/export`);
  await app.act('trip.archive', { trip: id });
  expect((await app.get('/api/trips')).find((t: any) => t.id === id).archived).toBe(true);
  await app.act('trip.restore', { trip: id });
  expect(await app.get(`/api/trips/${id}/export`)).toEqual(before);
  await app.act('trip.delete', { trip: id });
  expect((await app.get('/api/trips')).some((t: any) => t.id === id)).toBe(false);
});

test('PLAN-3: the bundled place list finds Krakow and Salzburg without the internet', async () => {
  for (const [query, lat] of [['Krakow', 50.06], ['Salzburg', 47.8]] as const) {
    const [first] = await app.get(`/api/places?q=${query}`);
    expect(first.lat).toBeCloseTo(lat, 0);
    expect(first.lon).toBeGreaterThan(10);
  }
});

test('PLAN-4: Europe version 2 has every stop, leg, date and total', async () => {
  const { plan } = await app.option(await europe());
  const expected = fixture('europe-2026.expected.json').A2;
  expect(plan.stops.map((s: any) => ({ place: s.place, arrive: s.arrive, depart: s.depart }))).toEqual(expected.stops);
  expect(plan.legs).toHaveLength(9);
  expect(plan.summary).toMatchObject({ cost: expected.cost, shares: expected.shares, travel_minutes: 4265 });
});

test('PLAN-5: the draft shows its difference from the version it started from', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 3, nights: 7 });
  await app.edit(id, 'stop.update', { stop: 5, nights: 5 });
  const option = await app.option(id);
  expect(option.difference).toMatchObject({ total: '-100.00', travel_minutes: 0, nights_away: 0 });
  expect(option.changes.map((c: any) => c.summary)).toEqual(['Changed nights from 6 to 7 at Salzburg', 'Changed nights from 6 to 5 at Florence']);
});

test('PLAN-6: going over the length limit warns and can still be saved', async () => {
  const id = await europe();
  await app.act('trip.update', { trip: id, length_limit_nights: 30 });
  expect((await app.option(id)).plan.nights_over_limit).toBe(1);
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  expect((await app.option(id)).plan.nights_over_limit).toBe(2);
  await app.edit(id, 'draft.save', { kind: 'iteration' });
});

test('PLAN-7: a leg chooses from a shortlist that is kept by pair and direction', async () => {
  const id = await app.load(europeV1());
  const add = async (minutes: number, price: number) =>
    (await app.act('transport.add', { trip: id, duration_minutes: minutes, price_per_person: price, segments: [{ mode: 'bus', from: 'salzburg', to: 'florence' }] })).transport;
  await add(600, 20);
  const second = await add(400, 90);
  await app.edit(id, 'leg.choose_transport', { leg: 4, transport: second });
  let { plan } = await app.option(id);
  expect(plan.legs[3]).toMatchObject({ price_per_person: 90, duration_minutes: 400, transport: second });
  await app.edit(id, 'stop.move', { from: 4, to: 6 });
  ({ plan } = await app.option(id));
  expect(plan.legs[3]).toMatchObject({ from: 'salzburg', to: 'cinque-terre', price_per_person: null, transport: null });
  expect(plan.summary.missing_prices).toBeGreaterThan(0);
  await app.edit(id, 'stop.move', { from: 6, to: 4 });
  ({ plan } = await app.option(id));
  expect(plan.legs[3].shortlist).toHaveLength(3);
  await app.edit(id, 'leg.choose_transport', { leg: 4, transport: second });
  await app.act('transport.update', { trip: id, transport: second, price_per_person: 95 });
  expect((await app.option(id)).plan.legs[3].price_per_person).toBe(95);
});

test('PLAN-7: a leg with no options can be saved and counts as missing', async () => {
  const id = await app.load(europeV1());
  await app.edit(id, 'stop.add', { place: { name: 'Vienna', lat: 48.21, lon: 16.37 }, at: 3 });
  // The stop's own rate is estimated (EST-3). The two legs have no way of travelling to estimate from.
  expect((await app.option(id)).plan.summary).toMatchObject({ missing_prices: 2, missing_durations: 2 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
});

test('PLAN-8: a ticket is counted once and warns when its legs no longer match', async () => {
  const id = await europe();
  let { plan } = await app.option(id);
  expect(plan.tickets[0]).toMatchObject({ price_per_person: 5500, legs: [1, 9], broken: false });
  expect(plan.summary.cost.tickets).toBe('11000.00');
  await app.edit(id, 'stop.remove', { stop: 1 });
  ({ plan } = await app.option(id));
  expect(plan.tickets[0].broken).toBe(true);
  const state = await app.option(id);
  const refused = await app.post('draft.save', { trip: id, option: 'A', revision: state.revision, kind: 'iteration' });
  expect(refused.body.error).toBe('Return flights no longer matches its legs. Mark its legs again or remove it.');
  await app.edit(id, 'ticket.update', { ticket: 'long-haul', legs: [1, 8] });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
});

test('PLAN-9: stay rates, daily spend and other costs change the total', async () => {
  const id = await europe();
  await app.edit(id, 'plan.set_daily_spend', { amount: 160 });
  expect((await app.option(id)).difference.total).toBe('580.00');
  await app.edit(id, 'cost.add', { name: 'Insurance', amount: 200, per_person: true });
  expect((await app.option(id)).difference.total).toBe('980.00');
});
