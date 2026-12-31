/* eslint-disable @typescript-eslint/no-explicit-any */
// The app's own estimates on a plan (specs/0012).
import { afterEach, beforeEach, expect, test } from 'vitest';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeEach(async () => { app = await startApp(); });
afterEach(async () => { await app.close(); });

const MELBOURNE = { name: 'Melbourne', lat: -37.81, lon: 144.96 };
const KRAKOW = { name: 'Krakow', lat: 50.06, lon: 19.94 };
const SALZBURG = { name: 'Salzburg', lat: 47.8, lon: 13.04 };
const plan = async (id: string) => (await app.option(id)).plan;
const stop = async (id: string, n = 1) => (await plan(id)).stops[n - 1];
const byApp = { basis: 'estimate', made_by: 'app' };
const claude = { actor: 'assistant' };

async function newTrip() {
  const { trip: id } = await app.act('trip.create', { name: 'New' });
  await app.act('trip.update', { trip: id, home: MELBOURNE });
  return id;
}
/** Europe with its daily spend and the version's own estimates removed, so that each stop gets one. */
async function europePerStop() {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'plan.set_daily_spend', { amount: null });
  await app.edit(id, 'plan.fill_estimates');
  return id;
}
const rhodes = async (id: string) => (await plan(id)).stops.find((s: any) => s.name === 'Rhodes').position;

test('EST-1: a stop with its own daily spend counts its own nights, and the rest use the version\'s', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const before = await app.get(`/api/trips/${id}/export`);
  expect(JSON.stringify(before)).not.toMatch(/daily_style|made_by/);
  expect(before.options[0].versions[1].stops.some((s: any) => 'daily_spend_per_person' in s)).toBe(false);

  const at = await rhodes(id);
  await app.edit(id, 'stop.set_daily_spend', { stop: at, amount: 200 });
  expect((await plan(id)).summary.cost).toMatchObject({ daily_spend: '9200.00', total: '35033.31' });

  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const file = await app.get(`/api/trips/${id}/export`);
  expect(file.options[0].versions[2].stops[at - 1].daily_spend_per_person).toBe(200);
  const copy = await app.load(file);
  expect(await app.get(`/api/trips/${copy}/export`)).toEqual(file);
  expect((await plan(copy)).summary.cost.total).toBe('35033.31');
  await app.edit(copy, 'stop.move', { from: at, to: 1 });
  expect(await stop(copy)).toMatchObject({ name: 'Rhodes', daily_spend_per_person: 200 });
  expect((await plan(copy)).summary.cost.daily_spend).toBe('9200.00');
});

test('EST-1: a negative daily spend is refused, and clearing it goes back to the version\'s', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const { revision } = await app.option(id);
  const refused = await app.post('stop.set_daily_spend', { trip: id, option: 'A', revision, stop: 1, amount: -1 });
  expect(refused.status).toBe(400);
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: 90, style: 'eat_out' });
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: null });
  const cleared = await stop(id);
  expect([cleared.daily_spend_per_person, cleared.daily_style, cleared.daily_spend.own, cleared.daily_spend.amount]).toEqual([undefined, undefined, false, 150]);
});

test('EST-2: a style sets the app\'s estimate over what was there, and a typed step keeps only the label', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: 77 });
  const expected = fixture('cost-estimates.expected.json').places.Krakow;
  for (const style of ['eat_out', 'splurge', 'all_inclusive', 'one_meal']) {
    await app.edit(id, 'stop.set_daily_spend', { stop: 1, style });
    expect(await stop(id)).toMatchObject({ daily_style: style, daily_spend_per_person: expected[style], provenance: { daily_spend_per_person: byApp } });
  }
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: 160 });
  const typed = await stop(id);
  expect([typed.daily_spend.amount, typed.daily_spend.provenance, typed.daily_style]).toEqual([160, null, 'one_meal']);
});

test('EST-3: a stop, a way of travelling and a ticket added without a figure get an estimate', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW }, claude);
  const krakow = await stop(id);
  expect(krakow).toMatchObject({ daily_spend_per_person: 150, nightly_rate: 310, provenance: { daily_spend_per_person: byApp, nightly_rate: byApp } });
  expect(krakow.daily_style).toBeUndefined();

  const segments = [{ mode: 'flight', from: 'melbourne', to: 'krakow' }];
  const { transport } = await app.act('transport.add', { trip: id, segments });
  await app.edit(id, 'leg.choose_transport', { leg: 1, transport });
  const { legs } = await plan(id);
  expect(legs[0].price_per_person).toBeGreaterThan(1000);
  expect(legs[0].provenance.price_per_person).toMatchObject(byApp);
  // Going by train instead makes the app's figure out of date, so it is worked out again.
  await app.act('transport.update', { trip: id, transport, segments: [{ ...segments[0], mode: 'boat' }] });
  expect((await plan(id)).legs[0].price_per_person).toBeGreaterThan(3000);

  await app.edit(id, 'ticket.add', { name: 'Return', price_per_person: null, legs: [1, 2] });
  const { tickets: [ticket], summary } = await plan(id);
  // Both legs are added up before rounding to 10.
  expect(Math.abs(ticket.price_per_person - 2 * legs[0].price_per_person)).toBeLessThanOrEqual(10);
  expect(ticket.provenance.price_per_person).toMatchObject(byApp);
  expect(summary).toMatchObject({ missing_prices: 0, estimates: 3 });

  // A figure given is kept, and a version with a daily spend needs none at its stops.
  await app.edit(id, 'plan.set_daily_spend', { amount: 100 });
  await app.edit(id, 'stop.add', { place: SALZBURG, nightly_rate: 99 });
  expect(await stop(id, 2)).toMatchObject({ nightly_rate: 99, daily_spend: { own: false, amount: 100 } });
  expect((await stop(id, 2)).provenance).toBeUndefined();
});

test('EST-3: a cleared figure stays blank until asked for', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'stop.update', { stop: 1, nightly_rate: null });
  await app.edit(id, 'stop.update', { stop: 1, nights: 3, place: SALZBURG });
  expect((await stop(id)).nightly_rate).toBeNull();
  expect((await plan(id)).estimable).toBe(1);
  await app.edit(id, 'plan.fill_estimates');
  expect((await stop(id)).nightly_rate).toBe(380);
  expect((await plan(id)).estimable).toBe(0);
});

test('EST-3: estimating what\'s missing fills the US and Canada trip, and one undo restores it', async () => {
  const id = await app.load(fixture('us-canada.json'));
  await app.edit(id, 'stop.update', { stop: 2, nightly_rate: 123 });
  const before = await plan(id);
  await app.edit(id, 'plan.fill_estimates');
  const after = await plan(id);
  expect(after.stops.every((s: any) => s.nightly_rate !== null)).toBe(true);
  expect(after.stops[1].nightly_rate).toBe(123);
  expect(after.stops[1].provenance?.nightly_rate).toBeUndefined();
  // Hotels in the USA are priced in USD, everything else in AUD.
  expect(new Set(after.stops.map((s: any) => s.currency))).toEqual(new Set(['USD', undefined]));
  for (const [i, leg] of after.legs.entries()) {
    expect(leg.price_per_person === null, `leg ${i + 1}`).toBe(!leg.segments.length || (Boolean(leg.ticket) && before.legs[i].price_per_person === null));
  }
  expect(after.stops.flatMap((s: any) => s.activities ?? []).some((a: any) => a.price !== undefined)).toBe(false);
  await app.edit(id, 'draft.undo');
  expect((await plan(id)).stops).toEqual(before.stops);
  expect((await plan(id)).summary).toEqual(before.summary);
});

test('EST-4: a typed rate survives a new place and estimating, and the app\'s own figure follows the place', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'stop.update', { stop: 1, nightly_rate: 200 });
  await app.edit(id, 'stop.update', { stop: 1, place: SALZBURG });
  await app.edit(id, 'plan.fill_estimates');
  const moved = await stop(id);
  expect([moved.nightly_rate, moved.provenance.nightly_rate, moved.daily_spend_per_person]).toEqual([200, undefined, 175]);
  expect(moved.provenance.daily_spend_per_person.source).toContain('Austria');
});

test('EST-4: the version\'s daily spend replaces the app\'s estimates, except where a style was chosen', async () => {
  const id = await europePerStop();
  expect((await plan(id)).stops.every((s: any) => s.daily_spend.own)).toBe(true);
  const at = await rhodes(id);
  await app.edit(id, 'stop.set_daily_spend', { stop: at, style: 'splurge' });
  await app.edit(id, 'plan.set_daily_spend', { amount: 150 });
  for (const s of (await plan(id)).stops) {
    expect(s.daily_spend, s.name).toMatchObject(s.position === at ? { own: true, amount: 340 } : { own: false, amount: 150 });
  }
});

test('EST-4: the assistant cannot replace a typed daily spend, not even with a style', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: 160 });
  for (const change of [{ amount: 90 }, { style: 'splurge' }, { amount: null }]) {
    const { revision } = await app.option(id);
    const { status, body } = await app.post('stop.set_daily_spend', { trip: id, option: 'A', revision, stop: 1, ...change }, claude);
    expect([status, body.error]).toEqual([400, expect.stringContaining('typed')]);
  }
  expect(await stop(id)).toMatchObject({ daily_spend_per_person: 160 });
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, style: 'splurge' }, { ...claude, replace_typed: true });
  expect((await stop(id)).daily_spend_per_person).toBe(340);
});

test('EST-4: saved figures are the plan\'s own, not worked out again when read', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  // As if the bundled figures had been different when it was saved.
  const trip = app.store.get(id)!;
  Object.assign(trip.options[0].versions[0].stops[0], { nightly_rate: 111, daily_spend_per_person: 22 });
  app.store.put(trip);
  expect(await stop(id)).toMatchObject({ nightly_rate: 111, daily_spend_per_person: 22 });
});

test('EST-5: an estimate says what it is based on, in what the assistant reads and in the export', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: KRAKOW });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const exported = (await app.get(`/api/trips/${id}/export`)).options[0].versions[0].stops[0].provenance;
  for (const figures of [(await stop(id)).provenance, exported]) {
    for (const part of ['Australian Taxation Office', 'Poland', 'One meal out', '2026-27']) expect(figures.daily_spend_per_person.source).toContain(part);
    expect(figures.nightly_rate.source).toContain('scaled from meal rates');
  }
});

test('EST-6: an estimate in another currency is converted like any other price', async () => {
  const id = await newTrip();
  await app.edit(id, 'stop.add', { place: { name: 'Dallas', lat: 32.78, lon: -96.81 } });
  expect(await stop(id)).toMatchObject({ nightly_rate: 210, currency: 'USD', daily_spend_per_person: 185 });
  // In a trip counted in USD it is the daily spend that is foreign.
  await app.act('trip.update', { trip: id, currency: 'USD' });
  const dallas = await stop(id);
  expect([dallas.currency, dallas.daily_spend.currency]).toEqual([undefined, 'AUD']);
});
