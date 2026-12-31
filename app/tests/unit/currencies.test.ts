import { expect, test } from 'vitest';
import { summarise } from '../../src/core/calc.ts';
import { isOld, ratesTo } from '../../src/core/money.ts';
import { clone } from '../../src/core/types.ts';
import { readRates } from '../../src/server/rates.ts';
import { fixture } from '../fixtures.ts';

const trip = fixture('three-countries.json');
const answers = fixture('three-countries.rates.json');
const expected = fixture('three-countries.expected.json');
const now = new Date('2026-12-31T00:00:00Z');
const at = (set: string) => ({ ...trip, rates: ratesTo('AUD', set === 'none' ? null : readRates(answers[set], now)) });

test('FX-2: each set of rates gives the expected costs and shares', () => {
  for (const set of ['first', 'second']) {
    for (const version of trip.options[0].versions) expect(summarise(at(set), version), set).toMatchObject(expected[set][`A${version.number}`]);
  }
});

test('FX-2: rates work for a trip currency that is not the base, to 6 significant digits', () => {
  const rates = ratesTo('USD', readRates(answers.first, now));
  expect(rates.AUD).toEqual({ rate: 0.65128, date: '2026-10-01' });
  expect(rates.NZD.rate).toBe(0.572101);
  expect(rates.USD).toBeUndefined();
});

test('FX-4: with no rates, prices in other currencies are counted as not converted', () => {
  for (const version of trip.options[0].versions) expect(summarise(at('none'), version).unconverted).toBe(9);
  expect(summarise(at('none'), trip.options[0].versions[0]).cost.total).toBe('4840.00');
});

test('FX-4: rates more than 7 days old are old', () => {
  expect(isOld('2026-12-23', now)).toBe(true);
  expect(isOld('2026-12-24', now)).toBe(false);
});

test('FX-5: at any rates, the two versions differ only by the extra night', () => {
  for (const set of ['first', 'second']) {
    const [a, b] = trip.options[0].versions.map((v: never) => Number(summarise(at(set), v).cost.total));
    expect((b - a).toFixed(2)).toBe(expected[set].difference);
  }
});

test('FX-3: an answer that is malformed or not above zero is refused whole', () => {
  const good = answers.first;
  for (const bad of [null, {}, [], 'x', [{ ...good[0], rate: 0 }, good[1]], [{ ...good[0], rate: -1 }], [{ ...good[0], rate: '1' }], [{ ...good[0], date: 'today' }], [good[0], { ...good[1], base: 'EUR' }]]) {
    expect(() => readRates(bad, now)).toThrow();
  }
  // The source also lists metals and the like, which are not three letter currencies.
  expect(Object.keys(readRates([...good, { ...good[0], quote: 'BTC2' }], now).units)).toEqual(['CAD', 'EUR', 'NZD', 'USD']);
});

test('FX-9: a paid stay counts the same after its nights change', () => {
  const plan = clone(trip.options[0].versions[0]);
  plan.stops[1].paid_total = 1500;
  const before = summarise(at('first'), plan).cost.stays;
  plan.stops[1].nights = 0;
  expect(summarise(at('first'), plan).cost.stays).toBe(before);
});
