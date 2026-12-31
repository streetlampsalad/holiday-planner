import { describe, expect, test } from 'vitest';
import { summarise, splitProblem } from '../../src/core/calc.ts';
import { chain } from '../../src/core/chain.ts';
import { clone } from '../../src/core/types.ts';
import { fixture } from '../fixtures.ts';

const europe = fixture('europe-2026.json');
const us = fixture('us-canada.json');
const [v1, v2] = europe.options[0].versions;

describe('the expected results in the fixtures', () => {
  for (const [name, trip] of [['europe-2026', europe], ['us-canada', us]] as const) {
    const expected = fixture(`${name}.expected.json`);
    for (const version of trip.options[0].versions) {
      const key = `A${version.number}`;
      test(`DATA-5: ${name} ${key} gives the expected nights, time, cost, shares and missing values`, () => {
        expect(summarise(trip, version)).toMatchObject(expected[key]);
      });
    }
  }
});

test('DATA-2: dates follow from the start date, transit nights and stop nights', () => {
  const summary = summarise(europe, v2);
  expect(summary.stops).toEqual(fixture('europe-2026.expected.json').A2.stops);
  expect(summary.home_arrive).toBe('2026-06-14');
  expect(summarise({ ...europe, start_date: null }, v2).stops).toBeUndefined();
});

test('DATA-3: nights in places and nights away', () => {
  expect(summarise(europe, v2)).toMatchObject({ nights_in_places: 29, nights_away: 31 });
});

test('DATA-4: travel time is the sum of the chosen transport of each leg', () => {
  expect(summarise(europe, v1).travel_minutes).toBe(4515);
  expect(summarise(europe, v2).travel_minutes).toBe(4265);
});

test('DATA-5: each line is rounded half-up to cents before adding', () => {
  const plan = clone(v2);
  plan.cost_items = [1, 2, 3].map((n) => ({ name: `c${n}`, amount: 1, currency: 'EUR', rate_to_trip_currency: 1.005, per_person: false }));
  expect(summarise(europe, plan).cost.cost_items).toBe('3.03');
});

test('DATA-6: each traveller has a share, rounded once, and the shares add to the total', () => {
  expect(summarise(europe, v2).shares).toEqual(['17266.66', '17266.65']);
  const plan = clone(v2);
  plan.tickets[0].split_percent = [100, 0];
  expect(summarise(europe, plan).shares).toEqual(['22766.66', '11766.65']);
  expect(splitProblem([60, 50], 2)).toBe('The split must add to 100');
});

test('DATA-7: a missing price or duration is counted, never taken as zero silently', () => {
  expect(summarise(us, us.options[0].versions[0])).toMatchObject({ missing_prices: 19, missing_durations: 9 });
});

test('PLAN-5: moving a night from Florence to Salzburg changes dates and cost but not travel time', () => {
  const plan = clone(v2);
  plan.stops.find((s: { place: string }) => s.place === 'salzburg').nights = 7;
  plan.stops.find((s: { place: string }) => s.place === 'florence').nights = 5;
  const after = summarise(europe, plan);
  expect(after.cost.total).toBe('34433.31');
  expect(after.stops!.find((s) => s.place === 'cinque-terre')!.arrive).toBe('2026-05-25');
  expect(after.travel_minutes).toBe(4265);
});

test('PLAN-9: daily spend is per person per night in places', () => {
  const after = summarise(europe, { ...v2, daily_spend_per_person: 160 });
  expect(Number(after.cost.total) - Number(summarise(europe, v2).cost.total)).toBeCloseTo(580, 2);
});

test('DATA-1: there is always one more leg than stops', () => {
  expect(chain(europe.home, v2)).toHaveLength(v2.stops.length + 1);
});
