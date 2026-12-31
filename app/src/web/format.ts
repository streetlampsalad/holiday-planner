import type { TimeSplit } from '../core/time.ts';

/** Cents only when there are some, and then always two digits. */
const cents = (amount: string | number) => {
  const digits = Number.isInteger(Number(amount)) ? 0 : 2;
  return { minimumFractionDigits: digits, maximumFractionDigits: digits };
};
export function money(amount: string | number, currency: string, estimate = false): string {
  const format = (currencyDisplay: 'narrowSymbol' | 'symbol') =>
    new Intl.NumberFormat('en-AU', { style: 'currency', currency, currencyDisplay, ...cents(amount) }).format(Number(amount));
  let text: string;
  try {
    text = format('narrowSymbol');
  } catch {
    // The TV's old browser does not have the narrow symbol (specs/0009, SHOW-12).
    text = format('symbol');
  }
  return `${estimate ? '~' : ''}${text}`;
}
/** An amount with its currency code, such as 500 USD. Many currencies share the $ sign. */
export function coded(amount: string | number, currency: string): string {
  return `${new Intl.NumberFormat('en-AU', cents(amount)).format(Number(amount))} ${currency}`;
}
interface PricedItem {
  currency?: string;
  /** In the trip's currency. null when there is no exchange rate. */
  converted?: string | null;
}
/** A price as it is really charged, and what it comes to in the trip's currency when that is another (FX-2). */
export function price(amount: number, item: PricedItem, tripCurrency: string, estimate = false): string {
  if (!item.currency || item.currency === tripCurrency) return money(amount, tripCurrency, estimate);
  return `${estimate ? '~' : ''}${coded(amount, item.currency)} (${item.converted ? coded(item.converted, tripCurrency) : 'not converted'})`;
}
export function duration(minutes: number | null, estimate = false): string {
  if (minutes === null) return 'time unknown';
  const [h, m] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  return `${estimate ? '~' : ''}${[h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ')}`;
}
/** For figures too big for minutes to matter. */
export const hours = (minutes: number) => `${Math.round(minutes / 60)} h`;
/** The share of waking time spent travelling, or nothing while it is unknown (TIME-5). */
export const travelShare = ({ travel_share_percent: share, approximate }: TimeSplit) => (share === null ? '' : `${approximate ? '~' : ''}${share}%`);
export function day(date: string): string {
  return new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}
/** A date with its year, when it is not this year. */
export function fullDay(date: string): string {
  const year = date.slice(0, 4);
  return year === String(new Date().getFullYear()) ? day(date) : `${day(date)} ${year}`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nights = (n: number) => plural(n, 'night');
export const MODE_NAMES: Record<string, string> = { flight: 'Flight', train: 'Train', car: 'Car', bus: 'Bus', boat: 'Boat' };
export const MODE_ICONS: Record<string, string> = { flight: 'plane', train: 'train-front', car: 'car', bus: 'bus', boat: 'ship' };
