// The app's own rough figures for blank prices (specs/0012, EST-6). Plain rules: finding out where a
// place is belongs to the server.
import type { Mode } from './types.ts';

export const STYLES = ['one_meal', 'eat_out', 'splurge', 'all_inclusive'] as const;
export type Style = (typeof STYLES)[number];
export const STYLE_NAMES: Record<Style, string> = { one_meal: 'One meal out', eat_out: 'Eating out', splurge: 'Splurge', all_inclusive: 'All inclusive' };

/** A cost group in the Australian Taxation Office's TD 2026/4, or Australia itself. */
export type Group = 1 | 2 | 3 | 4 | 5 | 6 | 'AU';
export interface Area {
  country: string;
  group: Group;
  /** Daily meals and average hotel rate in USD, for the USA outside Alaska and Hawaii. */
  us_city?: { name?: string; meals: number; hotel: number };
}
export interface Estimate {
  amount: number;
  currency: string;
  source: string;
}

const RATES: Record<Group, { meals: number; extras: number; top_meals: number; top_extras: number }> = {
  1: { meals: 75, extras: 25, top_meals: 120, top_extras: 30 },
  2: { meals: 110, extras: 30, top_meals: 180, top_extras: 40 },
  3: { meals: 150, extras: 35, top_meals: 230, top_extras: 45 },
  4: { meals: 195, extras: 35, top_meals: 290, top_extras: 50 },
  5: { meals: 235, extras: 40, top_meals: 365, top_extras: 60 },
  6: { meals: 280, extras: 45, top_meals: 415, top_extras: 60 },
  AU: { meals: 145, extras: 25, top_meals: 145, top_extras: 25 },
};
const TOP_US_MEALS = 92;
/** Dinner out, and a quarter of the restaurant price for the other two meals. */
const ONE_MEAL = 0.58;
const STAY_PER_MEALS = 1.6;
const HOTEL_TAX = 1.15;
const TRAVEL: Record<Mode, { base: number; per_km: number }> = {
  flight: { base: 250, per_km: 0.055 },
  train: { base: 20, per_km: 0.1 },
  bus: { base: 10, per_km: 0.07 },
  car: { base: 0, per_km: 0.15 },
  boat: { base: 40, per_km: 0.2 },
};
const ATO = 'Australian Taxation Office travel rates, 2026-27';
const GSA = 'US General Services Administration rates, 2027';

// The products are taken to a tenth of a cent first, so that 82.5 is not 82.4999.
const nearest = (value: number, step: number) => Math.round(Number((value / step).toFixed(6))) * step;
const usPlace = (city: NonNullable<Area['us_city']>) => city.name ?? 'the standard rate';

export function dailySpend(area: Area, style: Style = 'one_meal'): Estimate {
  const rates = RATES[area.group];
  const scale = area.us_city ? area.us_city.meals / TOP_US_MEALS : 1;
  const amount = {
    one_meal: rates.meals * scale * ONE_MEAL + rates.extras,
    eat_out: rates.meals * scale + rates.extras,
    splurge: rates.top_meals * scale + rates.top_extras,
    all_inclusive: rates.extras,
  }[style];
  const scaled = area.us_city && style !== 'all_inclusive' ? `, scaled for ${usPlace(area.us_city)} with ${GSA}` : '';
  return { amount: nearest(amount, 5), currency: 'AUD', source: `${STYLE_NAMES[style]}, from ${ATO}: ${area.country}${scaled}` };
}

export function nightlyRate(area: Area, travellers: number): Estimate {
  const rooms = Math.ceil(travellers / 2);
  const forRooms = rooms > 1 ? `, for ${rooms} rooms` : '';
  if (area.us_city) {
    return { amount: nearest(area.us_city.hotel * HOTEL_TAX * rooms, 10), currency: 'USD', source: `Average hotel rate plus 15% tax for ${usPlace(area.us_city)}, from ${GSA}${forRooms}` };
  }
  return {
    amount: nearest(RATES[area.group].meals * STAY_PER_MEALS * rooms, 10), currency: 'AUD',
    source: `Weak guess: no hotel prices for ${area.country}, so scaled from meal rates (${ATO})${forRooms}`,
  };
}

export function fare(segments: { mode: Mode; km: number }[]): Estimate {
  const amount = segments.reduce((sum, s) => sum + TRAVEL[s.mode].base + TRAVEL[s.mode].per_km * s.km, 0);
  const km = Math.round(segments.reduce((sum, s) => sum + s.km, 0));
  const flies = segments.some((s) => s.mode === 'flight');
  return { amount: nearest(amount, 10), currency: 'AUD', source: `Rule of thumb by distance, ${km} km${flies ? ', economy' : ''} (December 2026)` };
}

/** Straight-line distance over the ground. */
export function kilometres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
