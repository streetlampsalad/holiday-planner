// Prices in their own currency, and what they come to in the trip's (specs/0013).
import { Decimal } from 'decimal.js';
import type { DailySpend, Priced, SavedRates } from './types.ts';

/** The newest exchange rates the app has: what 1 of the base currency buys. */
export interface RateTable {
  base: string;
  units: Record<string, { rate: number; date: string }>;
  /** When the app last got an answer. */
  fetched_at: string;
}
/** What 1 of each currency is worth in one trip's currency, and the date the source gives it. */
export type Rates = Record<string, { rate: number; date: string }>;

/** The rates for a trip, each rounded to 6 significant digits (FX-2). */
export function ratesTo(currency: string, table: RateTable | null): Rates {
  if (!table) return {};
  const units: RateTable['units'] = { ...table.units };
  const own = currency === table.base ? { rate: 1, date: '9999-12-31' } : units[currency];
  if (!own) return {};
  // The base has no row of its own, so it is as old as the row it is converted with.
  units[table.base] = { rate: 1, date: own.date };
  return Object.fromEntries(Object.entries(units).filter(([code]) => code !== currency).map(([code, { rate, date }]) => [code, {
    rate: new Decimal(own.rate).dividedBy(rate).toSignificantDigits(6, Decimal.ROUND_HALF_UP).toNumber(),
    date: own.date < date ? own.date : date,
  }]));
}

export const fromSaved = (saved: SavedRates): Rates => Object.fromEntries(Object.entries(saved.rates).map(([code, rate]) => [code, { rate, date: saved.date }]));

export interface Money {
  /** The trip's currency. */
  currency: string;
  rates?: Rates;
}
export const isForeign = (trip: Money, item: Priced) => (item.currency ?? trip.currency) !== trip.currency;

/** An amount in the trip's currency, not rounded, or null when there is no rate for its currency (FX-4). */
export function convert(trip: Money, amount: Decimal, item: Priced): Decimal | null {
  if (!isForeign(trip, item)) return amount;
  const rate = item.rate_to_trip_currency ?? trip.rates?.[item.currency!]?.rate;
  return rate === undefined ? null : amount.times(rate);
}

/** The daily spend's currency, in the shape the other prices have. */
export const dailySpendPrice = (of: DailySpend): Priced => ({ currency: of.daily_spend_currency, rate_to_trip_currency: of.daily_spend_rate_to_trip_currency });

/** The date of the oldest rate used, or null when no current rate was. */
export function oldest(dates: string[]): string | null {
  return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null;
}

/** More than 7 days old, so worth pointing out (FX-4). */
export const isOld = (date: string, today: Date) => Date.parse(today.toISOString().slice(0, 10)) - Date.parse(date) > 7 * 86_400_000;
