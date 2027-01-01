import { z } from 'zod';
import { dailySpendPrice, isForeign, type RateTable } from '../../core/money.ts';
import type { Actor, DailySpend, Figures, Place, Plan, Priced, Provenance, Stop, Trip } from '../../core/types.ts';
import { fail } from '../errors.ts';
import { currency, lat, lon, money, name, rate } from '../schemas.ts';

export interface Ctx {
  actor: Actor;
  request_id?: string;
  conversation?: string;
  /** The user asked for a figure they typed to change (AI-12). */
  replace_typed?: boolean;
  now: Date;
  /** Whether a video has been kept under this id (specs/0016). */
  /** A kept video, and how long it runs. */
  clip(id: string): { seconds?: number } | undefined;
  /** The newest exchange rates, which a save records (FX-6). */
  rates: RateTable | null;
}

export const placeRef = z.union([name, z.strictObject({ name, lat, lon })]).describe('A place id, or a new place with its position');
export type PlaceRef = z.infer<typeof placeRef>;

const slug = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';

export function addPlace(trip: Trip, place: Omit<Place, 'id'> & { id?: string }): string {
  let id = place.id ?? slug(place.name);
  if (place.id && trip.places.some((p) => p.id === place.id)) fail(`There is already a place with the id ${place.id}`);
  for (let n = 2; trip.places.some((p) => p.id === id); n += 1) id = `${slug(place.name)}-${n}`;
  trip.places.push({ ...place, id });
  return id;
}

export function getPlace(trip: Trip, id: string): Place {
  return trip.places.find((p) => p.id === id) ?? fail(`There is no place ${id} in this trip`);
}

export function resolvePlace(trip: Trip, ref: PlaceRef): string {
  if (typeof ref === 'string') return getPlace(trip, ref).id;
  const same = trip.places.find((p) => p.name === ref.name && Math.abs(p.lat - ref.lat) < 0.01 && Math.abs(p.lon - ref.lon) < 0.01);
  return same ? same.id : addPlace(trip, ref);
}

/** An item addressed by its position, counting from 1. */
export function at<T>(list: T[], position: number, what: string): T {
  return list[position - 1] ?? fail(`There is no ${what} ${position}`);
}

export function getOption(trip: Trip, label: string) {
  return trip.options.find((o) => o.label === label) ?? fail(`There is no option ${label}`);
}

export interface Meta {
  source?: string;
  checked_on?: string;
}

/**
 * Records where a figure came from (DATA-10). The assistant's figure is sourced with a link and an
 * estimate without one. A person setting a figure confirms it.
 */
export function figure(ctx: Ctx, current: Provenance | undefined, meta: Meta): Provenance | undefined {
  // What the app based its own estimate on says nothing about a figure the person gives (EST-4).
  const kept = ctx.actor === 'user' && !current?.made_by ? current : undefined;
  const source = meta.source ?? kept?.source;
  const checked_on = meta.checked_on ?? kept?.checked_on;
  const extra = { ...(source ? { source } : {}), ...(checked_on ? { checked_on } : {}) };
  if (ctx.actor === 'assistant') return { basis: source && /^https?:\/\//.test(source) ? 'sourced' : 'estimate', ...extra };
  return Object.keys(extra).length ? extra : undefined;
}

export function setFigure(ctx: Ctx, target: { provenance?: Figures }, field: string, value: unknown, meta: Meta = {}): void {
  setProvenance(target, field, value === null || value === undefined ? undefined : figure(ctx, target.provenance?.[field], meta));
}

export function setProvenance(target: { provenance?: Figures }, field: string, next: Provenance | undefined): void {
  const figures: Figures = { ...target.provenance };
  if (next) figures[field] = next;
  else delete figures[field];
  if (Object.keys(figures).length) target.provenance = figures;
  else delete target.provenance;
}

/** What an action that sets a price takes for its currency (FX-1, FX-7). */
export const pricedShape = {
  currency: currency.optional().describe('The currency the price is in, such as USD. The trip\'s when never given'),
  rate_to_trip_currency: rate.nullable().optional().describe('Only to fix a rate for this price. Leave out to use the current rate; null goes back to it'),
};
export const paidShape = { paid_total: money.nullable().optional().describe('What was really paid for all of it and everyone, in the trip\'s currency. null removes it') };
type PricedInput = { currency?: string; rate_to_trip_currency?: number | null };

/** Sets a price's currency and fixed rate. The trip's own currency is left out, and needs no rate. */
export function setCurrency(trip: Trip, target: Priced, input: PricedInput): void {
  if (input.currency !== undefined) {
    // A rate fixed for another currency means nothing here.
    if (input.currency !== (target.currency ?? trip.currency)) delete target.rate_to_trip_currency;
    target.currency = input.currency;
  }
  if (input.rate_to_trip_currency === null) delete target.rate_to_trip_currency;
  else if (input.rate_to_trip_currency !== undefined) target.rate_to_trip_currency = input.rate_to_trip_currency;
  if (!isForeign(trip, target)) {
    delete target.currency;
    delete target.rate_to_trip_currency;
  }
}

/** The currency is part of the figure, and so is a rate an assistant fixes (FX-1). */
export const reworksPrice = (ctx: Ctx, input: PricedInput) => input.currency !== undefined || (ctx.actor === 'assistant' && input.rate_to_trip_currency !== undefined);

/** No record of where a figure came from means the person typed it (DATA-10). */
export const isTyped = (provenance?: Provenance) => provenance?.basis === undefined || provenance.basis === 'typed';

/** A figure the person typed stays: an assistant replaces it only when they asked for that (AI-12). */
export function keepTyped(ctx: Ctx, current: Provenance | undefined, value: unknown, changes: boolean, what: string): void {
  if (ctx.actor !== 'assistant' || ctx.replace_typed || !changes || value === null || value === undefined || !isTyped(current)) return;
  fail(`The user typed ${what} themselves, so it stays. If they asked for it to change, send this again with replace_typed set to true.`);
}

const WORDS: Record<string, string> = { nightly_rate: 'the nightly rate', price_per_person: 'the price', duration_minutes: 'the duration', days: 'the days needed', amount: 'the amount', price: 'the price', paid_total: 'the amount paid' };

/**
 * Sets a figure and records where it came from. Every change to a figure that may already be there
 * goes through here, so that a typed one is protected. A new item leaves the field empty until then.
 */
export function changeFigure<T extends { provenance?: Figures }, K extends keyof T & string>(ctx: Ctx, target: T, field: K, value: T[K], meta: Meta = {}): void {
  const previous = target[field];
  const current = target.provenance?.[field];
  keepTyped(ctx, current, previous, previous !== value, WORDS[field] ?? field);
  target[field] = value;
  // An assistant sending a typed figure back unchanged leaves it typed.
  if (ctx.actor === 'assistant' && previous === value && value !== null && value !== undefined && isTyped(current)) return;
  setFigure(ctx, target, field, value, meta);
}

/** Everything a price comes to: the amount, its currency and a fixed rate. */
export const priceKey = (trip: Trip, price: Priced, amount: number | null | undefined) => JSON.stringify([amount ?? null, price.currency ?? trip.currency, price.rate_to_trip_currency ?? null]);

/**
 * Sets a price with its currency, and records where it came from. No price needs no currency.
 * undefined leaves the amount as it is. `also` says that something else it depends on has changed.
 */
export function setPrice<K extends string>(ctx: Ctx, trip: Trip, target: Priced & { provenance?: Figures } & { [key in K]?: number | null }, field: K, amount: number | null | undefined, input: PricedInput & Meta, also = false, what = WORDS[field] ?? field): void {
  const previous = target[field];
  const before = priceKey(trip, target, previous);
  const current = target.provenance?.[field];
  if (amount !== undefined) (target as Record<K, number | null>)[field] = amount;
  const now = target[field];
  if (now === null || now === undefined) {
    if (amount === undefined && (input.currency !== undefined || typeof input.rate_to_trip_currency === 'number')) fail('Give the price first');
    delete target.currency;
    delete target.rate_to_trip_currency;
  } else setCurrency(trip, target, input);
  const changes = also || priceKey(trip, target, now) !== before;
  keepTyped(ctx, current, previous, changes, what);
  if (amount === undefined && !also && !reworksPrice(ctx, input)) return;
  if (ctx.actor === 'assistant' && !changes && now !== null && now !== undefined && isTyped(current)) return;
  setFigure(ctx, target, field, now, input);
}

/** What was really paid (FX-9). It is a figure of its own, so an assistant's is marked. */
export function setPaid(ctx: Ctx, target: { paid_total?: number; provenance?: Figures }, amount: number | null | undefined, meta: Meta): void {
  if (amount === undefined) return;
  changeFigure(ctx, target, 'paid_total', amount ?? undefined, meta);
  if (amount === null) delete target.paid_total;
}

/** Writes the currency and fixed rate of a daily spend, given in the shape the other prices have. */
export function setDailySpendPrice(of: DailySpend, price: Priced): void {
  delete of.daily_spend_currency;
  delete of.daily_spend_rate_to_trip_currency;
  if (!price.currency) return;
  of.daily_spend_currency = price.currency;
  if (price.rate_to_trip_currency) of.daily_spend_rate_to_trip_currency = price.rate_to_trip_currency;
}

/** Sets the amount and says where it came from, for the caller to keep. */
function changeDailySpend(ctx: Ctx, trip: Trip, of: DailySpend, current: Provenance | undefined, amount: number | null, input: PricedInput & Meta, what: string): Provenance | undefined {
  const price: Priced = dailySpendPrice(of);
  const previous = of.daily_spend_per_person;
  const before = priceKey(trip, price, previous);
  if (amount !== null) setCurrency(trip, price, input);
  const changes = priceKey(trip, amount === null ? {} : price, amount) !== before;
  keepTyped(ctx, current, previous, changes, what);
  of.daily_spend_per_person = amount;
  setDailySpendPrice(of, amount === null ? {} : price);
  if (ctx.actor === 'assistant' && !changes && amount !== null && isTyped(current)) return current;
  return amount === null ? undefined : figure(ctx, current, input);
}

export function setDailySpend(ctx: Ctx, trip: Trip, plan: Plan, amount: number | null, input: PricedInput & Meta): void {
  const next = changeDailySpend(ctx, trip, plan, plan.daily_spend_provenance, amount, input, 'the daily spend');
  if (next) plan.daily_spend_provenance = next;
  else delete plan.daily_spend_provenance;
}

/** A stop's own daily spend (EST-1). null takes it off, so that the version's applies. */
export function setStopDailySpend(ctx: Ctx, trip: Trip, stop: Stop, amount: number | null, input: PricedInput & Meta): void {
  setProvenance(stop, 'daily_spend_per_person', changeDailySpend(ctx, trip, stop, stop.provenance?.daily_spend_per_person, amount, input, 'the daily spend here'));
  if (amount === null) {
    delete stop.daily_spend_per_person;
    delete stop.daily_style;
  }
}
