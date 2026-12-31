import { expect, test } from 'vitest';
import { dailySpend, fare, kilometres, nightlyRate, type Area } from '../../src/core/estimates.ts';
import { STYLES } from '../../src/core/types.ts';
import { areaAt } from '../../src/server/estimates.ts';
import { fixture } from '../fixtures.ts';

const given = fixture('cost-estimates.json');
const expected = fixture('cost-estimates.expected.json');
const names = new Intl.DisplayNames(['en'], { type: 'region' });

test('EST-2: each living style gives the expected daily spend', () => {
  for (const { name, lat, lon } of given.places) {
    const area = areaAt({ lat, lon })!;
    for (const style of STYLES) expect(dailySpend(area, style).amount, `${name}, ${style}`).toBe(expected.places[name][style]);
  }
});

test('EST-6: places are found in the right country, cost group and city', () => {
  for (const { name, lat, lon, country, group, us_city } of given.places) {
    const area = areaAt({ lat, lon })!;
    expect([area.country, area.group], name).toEqual([names.of(country), group]);
    expect(area.us_city && { meals: area.us_city.meals, hotel: area.us_city.hotel }, name).toEqual(us_city);
  }
  expect(areaAt({ lat: -40, lon: -120 })).toBeNull();
});

test('EST-6: nightly rates and journeys give the expected figures', () => {
  for (const { name, lat, lon, travellers } of given.places) {
    const { amount, currency } = nightlyRate(areaAt({ lat, lon })!, travellers);
    expect([amount, currency], name).toEqual([expected.places[name].nightly_rate, expected.places[name].rate_currency]);
  }
  for (const { name, segments } of given.journeys) expect(fare(segments).amount, name).toBe(expected.journeys[name]);
  expect(kilometres({ lat: -37.81, lon: 144.96 }, { lat: 52.37, lon: 4.9 })).toBeCloseTo(16551, -2);
});

test('EST-5: an estimate names its source, place, style and year, and says when it is weak', () => {
  const krakow: Area = areaAt({ lat: 50.06, lon: 19.94 })!;
  const daily = dailySpend(krakow).source;
  for (const part of ['Australian Taxation Office', 'Poland', 'One meal out', '2026-27']) expect(daily).toContain(part);
  expect(nightlyRate(krakow, 2).source).toContain('scaled from meal rates');
});
