// Totals, dates and missing values (specs/0002). Plain functions: no database, no screen.
import { Decimal } from 'decimal.js';
import { convert, dailySpendPrice, isForeign, oldest, type Rates } from './money.ts';
import { timeSplit, type TimeSplit } from './time.ts';
import type { Activity, DailySpend, Figures, Payable, Plan, Provenance, Trip } from './types.ts';

export type Money = string;
export interface Summary {
  nights_in_places: number;
  nights_away: number;
  travel_minutes: number;
  /** activities is left out when no activity has a price (LIST-9). */
  cost: { transport: Money; tickets: Money; stays: Money; daily_spend: Money; cost_items: Money; activities?: Money; total: Money };
  shares: Money[];
  missing_prices: number;
  missing_durations: number;
  /** Prices left out because there is no rate for their currency (FX-4). */
  unconverted: number;
  /** The oldest current rate used and each rate, left out when nothing needed one (FX-3, FX-6). */
  rates?: { date: string; rates: Record<string, number> };
  /** Figures in the total that are the assistant's unconfirmed estimates (DATA-10). */
  estimates: number;
  estimated_durations: number;
  time: TimeSplit;
  stops?: { place: string; arrive: string; depart: string }[];
  home_arrive?: string;
}
/** rates is what 1 of each other currency is worth in the trip's. It is added when a trip is read, never stored. */
export type Basics = Pick<Trip, 'currency' | 'travellers' | 'split_percent' | 'start_date'> & { rates?: Rates };

const cents = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const sum = (values: Decimal[]) => values.reduce((a, b) => a.plus(b), new Decimal(0));
const isEstimate = (p?: Provenance) => p?.basis === 'estimate';

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A split must have one share per traveller and add to 100 (DATA-6). */
export function splitProblem(split: number[], travellers: number): string | null {
  if (split.length !== travellers) return `A split needs one percentage for each of the ${travellers} travellers`;
  if (split.some((p) => p < 0)) return 'A split cannot have a negative percentage';
  if (!sum(split.map((p) => new Decimal(p))).equals(100)) return 'The split must add to 100';
  return null;
}

type Part = keyof Omit<Summary['cost'], 'total'>;

/** What an activity comes to in the trip's currency, or null when it has no price or no rate (LIST-9). */
export function activityCost(trip: Basics, item: Activity): Decimal | null {
  if (item.paid_total !== undefined) return cents(new Decimal(item.paid_total));
  if (item.price === undefined) return null;
  const amount = convert(trip, new Decimal(item.price).times(item.per_person === false ? 1 : trip.travellers.length), item);
  return amount && cents(amount);
}

export function summarise(trip: Basics, plan: Plan): Summary {
  const travellers = trip.travellers.length;
  const lines: { part: Part; amount: Decimal; split: number[] }[] = [];
  let missingPrices = 0;
  let missingDurations = 0;
  let estimates = 0;
  let estimatedDurations = 0;
  let minutes = 0;

  let unconverted = 0;
  const used: Rates = {};

  /** One line of the total. Once paid, what was paid replaces the price (FX-9). */
  const add = (part: Part, item: Payable & { split_percent?: number[]; provenance?: Figures }, field: string, price: number | null | undefined, times: number) => {
    let amount: Decimal | null;
    if (item.paid_total !== undefined) amount = new Decimal(item.paid_total);
    else if (price === null || price === undefined) {
      missingPrices += 1;
      return;
    } else {
      amount = convert(trip, new Decimal(price).times(times), item);
      if (isForeign(trip, item) && item.rate_to_trip_currency === undefined && amount) used[item.currency!] = trip.rates![item.currency!];
    }
    if (!amount) {
      unconverted += 1;
      return;
    }
    if (isEstimate(item.provenance?.[item.paid_total === undefined ? field : 'paid_total'])) estimates += 1;
    const split = item.split_percent;
    lines.push({ part, amount: cents(amount), split: split?.length === travellers ? split : trip.split_percent });
  };

  const ticketIds = new Set(plan.tickets.map((t) => t.id));
  for (const leg of plan.legs) {
    if (leg.duration_minutes === null) missingDurations += 1;
    else {
      minutes += leg.duration_minutes;
      if (isEstimate(leg.provenance?.duration_minutes)) estimatedDurations += 1;
    }
    if (leg.ticket && ticketIds.has(leg.ticket)) continue;
    add('transport', leg, 'price_per_person', leg.price_per_person, travellers);
  }
  for (const ticket of plan.tickets) {
    if (plan.legs.some((l) => l.ticket === ticket.id)) add('tickets', ticket, 'price_per_person', ticket.price_per_person, travellers);
  }
  for (const stop of plan.stops) {
    if (stop.nights || stop.paid_total !== undefined) add('stays', stop, 'nightly_rate', stop.nightly_rate, stop.nights);
  }
  const nights = plan.stops.reduce((n, s) => n + s.nights, 0);
  // A stop's own daily spend is a line of its own. The version's covers the nights that are left (EST-1).
  const dailySpend = (of: DailySpend, provenance: Provenance | undefined, count: number) => {
    if (count) add('daily_spend', { ...dailySpendPrice(of), provenance: provenance && { amount: provenance } }, 'amount', of.daily_spend_per_person, travellers * count);
  };
  let shared = nights;
  for (const stop of plan.stops) {
    if (stop.daily_spend_per_person === undefined) continue;
    dailySpend(stop, stop.provenance?.daily_spend_per_person, stop.nights);
    shared -= stop.nights;
  }
  if (plan.daily_spend_per_person !== null) dailySpend(plan, plan.daily_spend_provenance, shared);
  for (const item of plan.cost_items) add('cost_items', item, 'amount', item.amount, item.per_person ? travellers : 1);
  for (const item of plan.stops.flatMap((s) => s.activities ?? [])) {
    if (item.price !== undefined || item.paid_total !== undefined) add('activities', item, 'price', item.price, item.per_person === false ? 1 : travellers);
  }

  const part = (name: Part) => sum(lines.filter((l) => l.part === name).map((l) => l.amount));
  const parts = { transport: part('transport'), tickets: part('tickets'), stays: part('stays'), daily_spend: part('daily_spend'), cost_items: part('cost_items') };
  const activities = lines.some((l) => l.part === 'activities') ? part('activities') : null;
  const total = sum([...Object.values(parts), ...(activities ? [activities] : [])]);
  const shares = trip.travellers.slice(0, -1).map((_, i) => cents(sum(lines.map((l) => l.amount.times(l.split[i]).dividedBy(100)))));
  shares.push(total.minus(sum(shares)));

  const summary: Summary = {
    nights_in_places: nights,
    nights_away: nights + plan.legs.reduce((n, l) => n + l.transit_nights, 0),
    travel_minutes: minutes,
    cost: {
      transport: parts.transport.toFixed(2),
      tickets: parts.tickets.toFixed(2),
      stays: parts.stays.toFixed(2),
      daily_spend: parts.daily_spend.toFixed(2),
      cost_items: parts.cost_items.toFixed(2),
      ...(activities ? { activities: activities.toFixed(2) } : {}),
      total: total.toFixed(2),
    },
    shares: shares.map((s) => s.toFixed(2)),
    missing_prices: missingPrices,
    missing_durations: missingDurations,
    unconverted,
    estimates,
    estimated_durations: estimatedDurations,
    time: timeSplit(plan),
  };

  const date = oldest(Object.values(used).map((r) => r.date));
  if (date) summary.rates = { date, rates: Object.fromEntries(Object.entries(used).sort().map(([code, r]) => [code, r.rate])) };

  const start = plan.start_date ?? trip.start_date;
  if (start) {
    let day = start;
    summary.stops = plan.stops.map((stop, i) => {
      const arrive = addDays(day, plan.legs[i].transit_nights);
      day = addDays(arrive, stop.nights);
      return { place: stop.place, arrive, depart: day };
    });
    summary.home_arrive = addDays(day, plan.legs[plan.legs.length - 1].transit_nights);
  }
  return summary;
}

export const difference = (a: Money, b: Money): Money => new Decimal(a).minus(b).toFixed(2);
