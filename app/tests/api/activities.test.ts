/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());

const steps = fixture('us-canada.activities.json') as { step: string; compare_with?: string; actions: any[] }[];
const expected = fixture('us-canada.activities.expected.json');

const summaryOf = (plan: any) => ({
  stops_over: plan.stops_over,
  stops: Object.fromEntries(plan.stops.filter((s: any) => s.days).map((s: any) => [String(s.position), {
    place: s.place, nights: s.nights, planned: s.days.planned, free: s.days.free, full_days: s.days.full_days,
    no_longer_fits: s.days.list.filter((a: any) => !a.fits).map((a: any) => a.name),
    list: s.days.list.map((a: any) => [a.name, a.day]),
  }])),
});

/** The compare screen's rows, in the fixture's words: what is only in one column, and what takes longer. */
function rowsOf(result: any) {
  return Object.fromEntries(result.places.filter((p: any) => p.cells.some((c: any) => c.activities.length)).map((p: any) => {
    const [a, b] = p.cells;
    const key = (x: any) => x.name.trim().toLowerCase();
    const only = (one: any, other: any) => one.activities.filter((x: any) => x.highlight && !other.activities.some((y: any) => key(y) === key(x))).map((x: any) => x.name);
    return [p.place, {
      planned: [a.planned ?? 0, b.planned ?? 0],
      free: [a.free ?? a.nights, b.free ?? b.nights],
      only_first: only(a, b),
      only_second: only(b, a),
      time_differs: a.activities.filter((x: any) => x.highlight && b.activities.some((y: any) => key(y) === key(x))).map((x: any) => x.name),
    }];
  }));
}

async function run(actor: 'user' | 'assistant', check: boolean) {
  const id = await app.load(fixture('us-canada.json'));
  const extra = { actor };
  for (const { step, compare_with, actions } of steps) {
    if (compare_with) {
      // Save the plan now as option B, then make the compare step's changes to version 1 (the "add" state).
      await app.edit(id, 'draft.discard');
      for (const { action, ...input } of steps[0].actions) await app.edit(id, action, input, extra);
      await app.edit(id, 'draft.save', { kind: 'option' });
      await app.edit(id, 'draft.start', {}, {}, 'B');
      for (const { action, ...input } of actions) await app.edit(id, action, input, extra, 'B');
      const result = await app.get(`/api/trips/${id}/compare?v=B.1&v=B.draft`);
      if (check) expect(rowsOf(result)).toEqual(expected[step]);
      continue;
    }
    for (const { action, ...input } of actions) await app.edit(id, action, input, extra);
    if (check) expect(summaryOf((await app.option(id)).plan), step).toEqual(expected[step]);
  }
  return id;
}

test('LIST-2: the activity steps give the planned and free days in the expected file', async () => {
  await run('user', true);
});

test('LIST-7: the steps give the same result as the person and as the assistant', async () => {
  const results = [];
  for (const actor of ['user', 'assistant'] as const) {
    const id = await run(actor, false);
    const trip = await app.trip(id);
    results.push(trip.options.map((o: any) => summaryOf(o.plan)));
  }
  expect(results[1]).toEqual(results[0]);
});

test('LIST-4: activities keep their day when nights change and go with a removed stop until undo', async () => {
  const id = await app.load(fixture('us-canada.json'));
  await app.edit(id, 'activity.add', { stop: 2, name: 'Disneyland', day: 3 });
  await app.edit(id, 'stop.update', { stop: 2, nights: 0 });
  expect((await app.option(id)).plan.stops[1].days.list[0]).toMatchObject({ day: 3, fits: false });
  await app.edit(id, 'stop.update', { stop: 2, nights: 3 });
  expect((await app.option(id)).plan.stops[1].days.list[0]).toMatchObject({ day: 3, fits: true });
  await app.edit(id, 'stop.remove', { stop: 2 });
  expect((await app.option(id)).changes.at(-1).summary).toBe('Removed Anaheim and its 1 activity');
  await app.edit(id, 'draft.undo');
  expect((await app.option(id)).plan.stops[1].days.list).toHaveLength(1);
});

test('LIST-1: an activity with only a name has 1 day, no day number, and changes no totals', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 3, name: 'Castle' });
  const { plan } = await app.option(id);
  expect(plan.stops[2].days.list[0]).toMatchObject({ name: 'Castle', days: 1, day: null });
  const totals = fixture('europe-2026.expected.json').A2;
  delete totals.stops;
  delete totals.home_arrive;
  expect(plan.summary).toMatchObject(totals);
  for (const days of [-1, 0.3]) {
    const { revision } = await app.option(id);
    expect((await app.post('activity.add', { trip: id, option: 'A', revision, stop: 3, name: 'x', days })).status).toBe(400);
  }
});

test('LIST-3: a day shows its date, and a day outside the stay is refused', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 3, name: 'Castle', day: 2 });
  expect((await app.option(id)).plan.stops[2].days.list[0].date).toBe('2026-05-19');
  const { revision } = await app.option(id);
  const refused = await app.post('activity.add', { trip: id, option: 'A', revision, stop: 3, name: 'x', day: 8 });
  expect(refused.body.error).toBe('Day 8 is outside this stay, which has days 1 to 7');
});

test('LIST-5: lists are carried into a new option and then belong to it, and come back with a version', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 2, name: 'Old town' });
  await app.edit(id, 'draft.save', { kind: 'option' });
  expect((await app.option(id, 'B')).plan.stops[1].days.list).toHaveLength(1);
  await app.edit(id, 'activity.add', { stop: 2, name: 'Salt mine' }, {}, 'B');
  await app.edit(id, 'draft.save', { kind: 'iteration' }, {}, 'B');
  expect((await app.option(id, 'A')).plan.stops[1].days).toBeNull();
  await app.edit(id, 'draft.start', { from_version: 1 }, {}, 'B');
  expect((await app.option(id, 'B')).plan.stops[1].days.list.map((a: any) => a.name)).toEqual(['Old town']);
});

test('LIST-6: compare shows activities under each place and highlights those that differ', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 2, name: 'Old Town' });
  await app.edit(id, 'draft.save', { kind: 'option' });
  await app.edit(id, 'activity.add', { stop: 2, name: ' old town ' }, {}, 'B');
  const { places } = await app.get(`/api/trips/${id}/compare?v=B.1&v=B.draft`);
  const krakow = places.find((p: any) => p.place === 'krakow');
  expect(krakow.cells.map((c: any) => c.planned)).toEqual([1, 2]);
  expect(krakow.differs.activities).toBe(true);
});

const priceSteps = fixture('us-canada.activity-prices.json') as { step: string; compare_with?: string; actions: any[] }[];
const priceExpected = fixture('us-canada.activity-prices.expected.json');
const priced = (summary: any) => ({ activities: summary.cost.activities ?? '0.00', shares: summary.shares });

test('LIST-9: the priced steps give the expected costs and shares, as the person and as the assistant', async () => {
  for (const actor of ['user', 'assistant'] as const) {
    const id = await app.load(fixture('us-canada.json'));
    for (const { step, compare_with, actions } of priceSteps) {
      if (!compare_with) {
        for (const { action, ...input } of actions) await app.edit(id, action, input, { actor });
        const { summary } = (await app.option(id)).plan;
        expect(priced(summary), step).toEqual(priceExpected[step]);
        expect(summary.missing_prices).toBeGreaterThan(0);
        continue;
      }
      await app.edit(id, 'draft.discard');
      for (const { action, ...input } of priceSteps[0].actions) await app.edit(id, action, input, { actor });
      await app.edit(id, 'draft.save', { kind: 'option' });
      await app.edit(id, 'draft.start', {}, {}, 'B');
      for (const { action, ...input } of actions) await app.edit(id, action, input, { actor }, 'B');
      const result = await app.get(`/api/trips/${id}/compare?v=B.1&v=B.draft`);
      const [first, second] = result.columns.map((c: any) => priced(c.summary).activities);
      const costs = (i: number) => new Map(result.places.flatMap((p: any) => p.cells[i].activities.map((a: any) => [a.name, a])));
      const differs = [...costs(1).values()].filter((a: any) => a.highlight && costs(0).has(a.name) && (costs(0).get(a.name) as any).cost !== a.cost).map((a: any) => a.name);
      expect({ activities: [first, second], cost_differs: differs }).toEqual(priceExpected[step]);
    }
  }
});

test('LIST-9: a priced activity raises the total and each share, and one without a price is not missing', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 2, name: 'Walk' });
  let { summary } = (await app.option(id)).plan;
  expect(summary.cost).not.toHaveProperty('activities');
  expect(summary).toMatchObject({ missing_prices: 0, shares: ['17266.66', '17266.65'] });
  await app.edit(id, 'activity.add', { stop: 2, name: 'Tickets', price: 120 });
  summary = (await app.option(id)).plan.summary;
  expect(summary.cost).toMatchObject({ activities: '240.00', total: '34773.31' });
  expect(summary.shares).toEqual(['17386.66', '17386.65']);
});

test('LIST-9: a negative price, and another currency without a rate, are refused', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  for (const extra of [{ price: -1 }, { price: 10, currency: 'EUR' }, { per_person: false }]) {
    const { revision } = await app.option(id);
    expect((await app.post('activity.add', { trip: id, option: 'A', revision, stop: 2, name: 'x', ...extra })).status).toBe(400);
  }
  const file = fixture('europe-2026.json');
  file.options[0].versions[1].stops[1].activities = [{ name: 'x', days: 1, price: 10, currency: 'EUR' }];
  expect((await app.post('trip.create', { data: file })).body.error).toMatch(/rate_to_trip_currency/);
});

test("LIST-9: an assistant's price with no link marks the totals until the person changes it", async () => {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 2, name: 'Tickets', price: 120 }, { actor: 'assistant' });
  expect((await app.option(id)).plan.summary.estimates).toBe(1);
  await app.edit(id, 'activity.update', { stop: 2, activity: 1, price: 125 });
  expect((await app.option(id)).plan.summary.estimates).toBe(0);
});
