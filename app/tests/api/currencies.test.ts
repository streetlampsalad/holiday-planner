/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';
import { createPresentingApp, presentCode } from '../../src/server/present-app.ts';
import { keepRates, ratesFrom, RATES_URL, readRates } from '../../src/server/rates.ts';
import { createShows } from '../../src/server/show.ts';
import { Store } from '../../src/server/store.ts';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

const answers = fixture('three-countries.rates.json');
const expected = fixture('three-countries.expected.json');
const FX = { currency: 'USD' };
let app: App;
afterEach(async () => { await app?.close(); });

const start = async (set?: 'first' | 'second') => {
  app = await startApp();
  if (set) arrive(set);
};
const arrive = (set: 'first' | 'second') => app.store.putRates(readRates(answers[set], new Date()));
/** The three countries trip with only version 1, so that version 2 is a change made here. */
const oneVersion = () => {
  const trip = fixture('three-countries.json');
  trip.options[0].versions.length = 1;
  return trip;
};

test('FX-1: every kind of price keeps its amount and currency through new rates, a save, an export and an import', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  const { transport } = await app.act('transport.add', { trip: id, segments: [{ mode: 'bus', from: 'auckland', to: 'los-angeles' }], price_per_person: 11, currency: 'USD' });
  await app.edit(id, 'leg.choose_transport', { leg: 2, transport });
  await app.edit(id, 'stop.update', { stop: 1, nightly_rate: 12, ...FX });
  await app.edit(id, 'ticket.update', { ticket: 'open-jaw', price_per_person: 500, ...FX });
  await app.edit(id, 'cost.add', { name: 'Tour', amount: 14, per_person: false, ...FX });
  await app.edit(id, 'activity.add', { stop: 1, name: 'Zoo', price: 15, ...FX });
  await app.edit(id, 'plan.set_daily_spend', { amount: 16, currency: 'NZD' });
  const check = async (trip: string) => {
    const { plan } = await app.option(trip);
    expect(plan.legs[1]).toMatchObject({ price_per_person: 11, ...FX });
    expect(plan.legs[1].shortlist.find((o: any) => o.price_per_person === 11)).toMatchObject(FX);
    expect(plan.stops[0]).toMatchObject({ nightly_rate: 12, ...FX });
    expect(plan.tickets[0]).toMatchObject({ price_per_person: 500, ...FX });
    expect(plan.cost_items[2]).toMatchObject({ amount: 14, ...FX });
    expect(plan.stops[0].activities[1]).toMatchObject({ price: 15, ...FX });
    expect(plan).toMatchObject({ daily_spend_per_person: 16, daily_spend: { currency: 'NZD' } });
  };
  await check(id);
  arrive('second');
  await check(id);
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  await check(id);
  const file = await app.get(`/api/trips/${id}/export`);
  expect(JSON.stringify(file)).not.toContain('converted');
  const copy = await app.load(file);
  await check(copy);
  expect(await app.get(`/api/trips/${copy}/export`)).toEqual(file);
});

test('FX-1: changing the trip currency leaves every price in the currency it was entered in', async () => {
  await start('first');
  const { trip: id } = await app.act('trip.create', { name: 'New' });
  const place = { name: 'Hobbiton', lat: -37.9, lon: 175.7 };
  await app.edit(id, 'stop.add', { place, nights: 2, nightly_rate: 100 });
  await app.edit(id, 'cost.add', { name: 'US thing', amount: 5, currency: 'USD', rate_to_trip_currency: 2, per_person: false });
  await app.edit(id, 'cost.add', { name: 'Home thing', amount: 7, per_person: false });
  await app.edit(id, 'plan.set_daily_spend', { amount: 50 });
  await app.act('trip.update', { trip: id, currency: 'USD' });
  const { plan } = await app.option(id);
  expect(plan.stops[0]).toMatchObject({ nightly_rate: 100, currency: 'AUD', converted: '65.13' });
  expect(plan.daily_spend).toMatchObject({ currency: 'AUD' });
  expect(plan.cost_items.map((c: any) => [c.amount, c.currency, c.rate_to_trip_currency])).toEqual([[5, 'USD', undefined], [7, 'AUD', undefined]]);
});

test('FX-1: a typed price also keeps its currency, unless the user asked an assistant to change it', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  const ticket = async () => (await app.option(id)).plan.tickets[0];
  const { revision } = await app.option(id);
  const refused = await app.post('ticket.update', { trip: id, option: 'A', revision, ticket: 'open-jaw', currency: 'NZD' }, { actor: 'assistant' });
  expect(refused.body.error).toContain('The user typed the price themselves');
  const before = await ticket();
  expect(before.price_per_person).toBe(2150);
  // Sent back just as it is, it is still what the user typed.
  await app.edit(id, 'ticket.update', { ticket: 'open-jaw', price_per_person: 2150, currency: 'AUD' }, { actor: 'assistant' });
  expect(await ticket()).toEqual(before);
  await app.edit(id, 'ticket.update', { ticket: 'open-jaw', currency: 'NZD' }, { actor: 'assistant', replace_typed: true });
  expect(await ticket()).toMatchObject({ price_per_person: 2150, currency: 'NZD', provenance: { price_per_person: { basis: 'estimate' } } });
  expect((await app.option(id)).plan.summary.estimates).toBe(1);
});

test('FX-1: putting back a currency an assistant changed leaves every price as it was entered', async () => {
  await start('first');
  const { trip: id } = await app.act('trip.create', { name: 'New' });
  const place = { name: 'Hobbiton', lat: -37.9, lon: 175.7 };
  await app.edit(id, 'stop.add', { place, nights: 2, nightly_rate: 100 });
  await app.act('transport.add', { trip: id, segments: [{ mode: 'bus', from: 'hobbiton', to: 'hobbiton' }], price_per_person: 11 });
  await app.act('trip.update', { trip: id, currency: 'NZD' }, { actor: 'assistant' });
  await app.edit(id, 'stop.update', { stop: 1, nights: 3 });
  await app.edit(id, 'cost.add', { name: 'Tour', amount: 40, per_person: false });
  const [entry] = await app.get('/api/removed') as any[];
  const answer = await fetch(`${app.url}/api/removed/${entry.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  expect(answer.status).toBe(200);
  const trip = await app.trip(id);
  expect(trip.currency).toBe('AUD');
  expect(trip.shortlist[0].price_per_person).toBe(11);
  expect(trip.shortlist[0]).not.toHaveProperty('currency');
  const { plan } = await app.option(id);
  expect(plan.stops[0]).toMatchObject({ nightly_rate: 100, nights: 3 });
  expect(plan.stops[0]).not.toHaveProperty('currency');
  expect(plan.cost_items[0]).toMatchObject({ amount: 40, currency: 'NZD' });
});

test('FX-2: a price in another currency comes with what it is in the trip currency', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  await app.edit(id, 'ticket.update', { ticket: 'open-jaw', price_per_person: 500, currency: 'USD' });
  const { plan } = await app.option(id);
  expect(plan.tickets[0]).toMatchObject({ price_per_person: 500, currency: 'USD', converted: '767.72' });
  expect(plan.summary.cost.tickets).toBe('1535.44');
  expect(plan.cost_items[0]).not.toHaveProperty('converted');
});

test('FX-2: a presentation opened on a phone has the same total as the planner', async () => {
  await start('second');
  const id = await app.load(fixture('three-countries.json'));
  const phone = createPresentingApp(app.store, { announce: () => undefined, shows: createShows() });
  await new Promise<void>((done) => phone.listen(0, '127.0.0.1', done));
  const story = `/api/versions/${id}.A.2/story`;
  const answer = await fetch(`http://127.0.0.1:${(phone.address() as AddressInfo).port}${story}`, { headers: { cookie: `present=${presentCode(app.store)}` } });
  const [there, here] = [await answer.json(), await app.get(story)];
  phone.closeAllConnections();
  phone.close();
  expect(there).toEqual(here);
  expect(JSON.stringify(there)).toContain(expected.second.A2.cost.total);
});

test('FX-3: the app asks only for the base currency, keeps the answer and gives its date', async () => {
  const asked: { url?: string; headers: object }[] = [];
  const source = createServer((req, res) => {
    asked.push({ url: req.url, headers: req.headers });
    res.end(JSON.stringify(answers.second));
  });
  await new Promise<void>((done) => source.listen(0, '127.0.0.1', done));
  const { pathname, search } = new URL(RATES_URL);
  app = await startApp(undefined, { rates: ratesFrom(`http://127.0.0.1:${(source.address() as AddressInfo).port}${pathname}${search}`) });
  await vi.waitFor(() => expect(app.store.rates()).not.toBeNull());
  const id = await app.load(fixture('three-countries.json'));
  expect((await app.option(id)).plan.rates).toMatchObject({ date: '2026-12-30' });
  expect(search).toBe('?base=AUD');
  expect(asked.map((a) => a.url)).toEqual([`${pathname}?base=AUD`]);
  expect(JSON.stringify(asked)).not.toMatch(/Three countries|toronto/i);
  source.close();
});

test('FX-3: it asks again after 6 hours, not before, and a bad answer changes nothing', async () => {
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start();
  let time = Date.parse('2026-12-31T00:00:00Z');
  let body: unknown = answers.first;
  let asked = 0;
  let changed = 0;
  const keeper = keepRates(app.store, async () => { asked += 1; return body; }, () => { changed += 1; }, () => new Date(time));
  await keeper.refresh();
  time += 5 * 3_600_000;
  await keeper.refresh();
  expect([asked, changed]).toEqual([1, 1]);
  const kept = app.store.rates();
  time += 2 * 3_600_000;
  body = [{ date: '2026-12-31', base: 'AUD', quote: 'USD', rate: 0 }];
  await keeper.refresh();
  expect([asked, changed]).toEqual([2, 1]);
  expect(app.store.rates()).toEqual(kept);
  // A failure is not asked again at once.
  await keeper.refresh();
  expect(asked).toBe(2);
  time += 11 * 60_000;
  body = answers.second;
  await keeper.refresh();
  expect([asked, changed]).toEqual([3, 2]);
  quiet.mockRestore();
});

test('FX-4: with the source unreachable, a restarted app gives the same totals at the same date', async () => {
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start('first');
  const id = await app.load(fixture('three-countries.json'));
  const before = (await app.option(id)).plan;
  const store = app.store as Store;
  await app.close();
  app = await startApp(undefined, { store, rates: () => Promise.reject(new Error('offline')) });
  const after = (await app.option(id)).plan;
  expect(after.summary).toEqual(before.summary);
  expect(after.rates.date).toBe('2026-10-01');
  expect(after.rates.old).toBe(true);
  quiet.mockRestore();
});

test('FX-4: with no rates, the trip and the trip list count the prices not converted', async () => {
  await start();
  const id = await app.load(fixture('three-countries.json'));
  const { plan } = await app.option(id);
  expect(plan.summary).toMatchObject(expected.none.A2);
  expect(plan.tickets[0]).not.toHaveProperty('converted');
  expect(plan.stops[0]).toMatchObject({ nightly_rate: 289, currency: 'NZD', converted: null });
  expect((await app.get('/api/trips'))[0].options[0].unconverted).toBe(9);
});

test('FX-5: compare uses one set of rates, and new rates do not change an unchanged draft', async () => {
  await start('first');
  const id = await app.load(fixture('three-countries.json'));
  await app.edit(id, 'draft.start');
  for (const set of ['first', 'second'] as const) {
    arrive(set);
    const { columns } = await app.get(`/api/trips/${id}/compare?v=A.1&v=A.2`);
    expect(columns.map((c: any) => c.summary.cost.total)).toEqual([expected[set].A1.cost.total, expected[set].A2.cost.total]);
    expect(columns[0].summary.rates.rates).toEqual(columns[1].summary.rates.rates);
    expect((await app.option(id)).difference.total).toBe('0.00');
  }
});

test('FX-6: a saved version says what exchange rates did since, and keeps its rates in an export', async () => {
  await start('first');
  // Saved here, so that it records the first rates.
  const file = oneVersion();
  const id = await app.load(file);
  expect((await app.option(id)).plan.rate_change).toBeNull();
  await app.edit(id, 'leg.update', { leg: 4, transit_nights: 2 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  expect((await app.option(id)).plan.rate_change).toBeNull();
  arrive('second');
  const change = { amount: expected.rate_change, since: '2026-10-01' };
  const option = await app.option(id);
  expect(option.plan.rate_change).toEqual(change);
  expect(option.versions.map((v: any) => v.rate_change)).toEqual([null, change]);
  const exported = await app.get(`/api/trips/${id}/export`);
  expect(exported.options[0].versions[1].saved_rates).toEqual(expected.saved_rates);
  expect((await app.option(await app.load(exported))).plan.rate_change).toEqual(change);
});

test('FX-7: a fixed rate holds under any rates, and removing it follows the current one', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  const cost = async () => (await app.option(id)).plan.cost_items[1];
  expect(await cost()).toMatchObject({ amount: 120, converted: '180.00' });
  arrive('second');
  expect(await cost()).toMatchObject({ converted: '180.00' });
  await app.edit(id, 'cost.update', { cost: 2, rate_to_trip_currency: null });
  expect(await cost()).toMatchObject({ amount: 120, currency: 'USD', converted: '196.67' });
  // A rate fixed for one currency does not carry over to another.
  await app.edit(id, 'cost.update', { cost: 2, rate_to_trip_currency: 1.4 });
  await app.edit(id, 'cost.update', { cost: 2, currency: 'NZD' });
  expect(await cost()).not.toHaveProperty('rate_to_trip_currency');
});

test('FX-8: a trip from before this feature keeps its totals whatever the rates', async () => {
  const trip = fixture('europe-2026.json');
  const wanted = fixture('europe-2026.expected.json');
  await start();
  const id = await app.load(trip);
  for (const set of [null, 'first', 'second'] as const) {
    if (set) arrive(set);
    const { versions } = await app.option(id);
    expect(versions.map((v: any) => v.summary.cost.total)).toEqual([wanted.A1.cost.total, wanted.A2.cost.total]);
    expect(versions[1].summary).toMatchObject({ unconverted: 0 });
  }
  expect(await app.get(`/api/trips/${id}/export`)).toEqual(trip);
});

test('FX-9: what was paid counts in place of the converted price until it is removed', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  const at = { stop: 2, activity: 1 };
  const read = async () => (await app.option(id)).plan.stops[1].days.list[0];
  const before = await read();
  await app.edit(id, 'activity.update', { ...at, paid_total: 790 });
  for (const set of ['first', 'second'] as const) {
    arrive(set);
    expect(await read()).toMatchObject({ price: 500, currency: 'USD', cost: '790.00', paid_total: 790 });
  }
  arrive('first');
  await app.edit(id, 'activity.update', { ...at, paid_total: null });
  expect(await read()).toEqual(before);
});

test('FX-9: every kind of line takes a paid amount, and choosing other transport drops it', async () => {
  await start('first');
  const id = await app.load(oneVersion());
  await app.edit(id, 'leg.update', { leg: 2, paid_total: 1 });
  await app.edit(id, 'ticket.update', { ticket: 'open-jaw', paid_total: 2 });
  await app.edit(id, 'stop.update', { stop: 1, paid_total: 3 });
  await app.edit(id, 'cost.update', { cost: 1, paid_total: 4 });
  const { cost } = (await app.option(id)).plan.summary;
  expect(cost).toMatchObject({ transport: '612.11', tickets: '2.00', cost_items: '184.00' });
  expect((await app.post('leg.update', { trip: id, option: 'A', revision: (await app.option(id)).revision, leg: 1, paid_total: 5 })).body.error).toMatch(/ticket/);
  // Another quote for the same transport does not undo the payment.
  const { segments } = (await app.option(id)).plan.legs[1];
  const { transport } = await app.act('transport.add', { trip: id, segments: segments.map((x: any) => ({ mode: x.mode, from: x.from, to: x.to })), price_per_person: 9 });
  await app.edit(id, 'leg.choose_transport', { leg: 2, transport });
  expect((await app.option(id)).plan.legs[1]).toMatchObject({ price_per_person: 9, paid_total: 1 });
  await app.edit(id, 'leg.choose_transport', { leg: 2, transport: null });
  expect((await app.option(id)).plan.legs[1]).not.toHaveProperty('paid_total');
});
