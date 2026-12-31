import { expect, test } from 'vitest';
import { summarise } from '../../src/core/calc.ts';
import { timeSplit } from '../../src/core/time.ts';
import { clone } from '../../src/core/types.ts';
import { fixture } from '../fixtures.ts';

const europe = fixture('europe-2026.json');
const [v1, v2] = europe.options[0].versions;
const expected = fixture('europe-2026.time.expected.json');
const timed = { ...v2, leave_home_at: '11:00', get_home_at: '18:00' };

test('TIME-1: each Europe version divides into the expected parts, which add up to the whole trip', () => {
  for (const [key, version] of [['A1', v1], ['A2', v2]] as const) {
    const time = timeSplit(version);
    expect(time).toMatchObject(expected[key]);
    expect(time.travel_minutes + time.awake_minutes! + time.asleep_minutes).toBe(time.trip_minutes);
  }
});

test('TIME-2: home times make the whole trip exact, and need both', () => {
  expect(timeSplit(timed)).toMatchObject({ ...expected['A2 with times'], approximate: false });
  for (const one of [{ leave_home_at: '11:00' }, { get_home_at: '18:00' }]) expect(timeSplit({ ...v2, ...one })).toEqual(timeSplit(v2));
  expect(timeSplit(v2).approximate).toBe(true);
  expect(summarise({ ...europe, start_date: null }, v2).time).toEqual(timeSplit(v2));
});

test('TIME-3: a night train counts in full and adds no sleep', () => {
  const [day, night] = [clone(v2), clone(v2)];
  Object.assign(day.legs[3], { segments: [{ mode: 'train', from: 'salzburg', to: 'cinque-terre' }], duration_minutes: 360 });
  Object.assign(night.legs[3], { segments: day.legs[3].segments, duration_minutes: 600, transit_nights: 1 });
  const [a, b] = [timeSplit(day), timeSplit(night)];
  expect([b.travel_minutes - a.travel_minutes, b.trip_minutes - a.trip_minutes, b.asleep_minutes - a.asleep_minutes]).toEqual([240, 1440, 0]);
});

test('TIME-4: a flight says it may leave out airport time until its extra time is given, even as 0', () => {
  for (const extra_minutes of [90, 0]) {
    const plan = clone(v2);
    plan.legs[1].extra_minutes = extra_minutes;
    expect(timeSplit(plan).flights_without_extra).toBe(expected.A2.flights_without_extra - 1);
  }
});

test('TIME-5: an unknown travel time, or travel that does not fit, gives no awake time and no share', () => {
  const us = fixture('us-canada.json');
  const summary = summarise(us, us.options[0].versions[0]);
  expect(summary).toMatchObject({ missing_durations: 9, time: { awake_minutes: null, travel_share_percent: null } });
  const long = clone(v2);
  long.legs[0].duration_minutes = 40_000;
  expect(timeSplit(long)).toMatchObject({ awake_minutes: null, travel_share_percent: null });
  const estimated = clone(timed);
  estimated.legs[1].provenance = { duration_minutes: { basis: 'estimate' } };
  expect(timeSplit(estimated).approximate).toBe(true);
});
