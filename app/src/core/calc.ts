// Totals, dates and missing values (specs/0002). Plain functions: no database, no screen.
import { Decimal } from 'decimal.js';
import { timeSplit, type TimeSplit } from './time.ts';
import type { Activity, Plan, Provenance, Trip } from './types.ts';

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
  /** Figures in the total that are the assistant's unconfirmed estimates (DATA-10). */
  estimates: number;
  estimated_durations: number;
  time: TimeSplit;
  stops?: { place: string; arrive: string; depart: string }[];
  home_arrive?: string;
}
export type Basics = Pick<Trip, 'currency' | 'travellers' | 'split_percent' | 'start_date'>;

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

/** What a priced activity comes to in the trip's currency, or null when it has no price (LIST-9). */
export function activityCost(trip: Basics, item: Activity): Decimal | null {
  if (item.price === undefined) return null;
  let amount = new Decimal(item.price).times(item.per_person === false ? 1 : trip.travellers.length);
  if (item.currency && item.currency !== trip.currency) amount = amount.times(item.rate_to_trip_currency ?? 1);
  return cents(amount);
}

export function summarise(trip: Basics, plan: Plan): Summary {
  const travellers = trip.travellers.length;
  const lines: { part: Part; amount: Decimal; split: number[] }[] = [];
  let missingPrices = 0;
  let missingDurations = 0;
  let estimates = 0;
  let estimatedDurations = 0;
  let minutes = 0;

  const add = (part: Part, amount: Decimal, split: number[] | undefined, provenance?: Provenance) => {
    if (isEstimate(provenance)) estimates += 1;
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
    if (leg.price_per_person === null) missingPrices += 1;
    else add('transport', new Decimal(leg.price_per_person).times(travellers), leg.split_percent, leg.provenance?.price_per_person);
  }
  for (const ticket of plan.tickets) {
    if (!plan.legs.some((l) => l.ticket === ticket.id)) continue;
    if (ticket.price_per_person === null) missingPrices += 1;
    else add('tickets', new Decimal(ticket.price_per_person).times(travellers), ticket.split_percent, ticket.provenance?.price_per_person);
  }
  for (const stop of plan.stops) {
    if (!stop.nights) continue;
    if (stop.nightly_rate === null) missingPrices += 1;
    else add('stays', new Decimal(stop.nightly_rate).times(stop.nights), stop.split_percent, stop.provenance?.nightly_rate);
  }
  const nights = plan.stops.reduce((n, s) => n + s.nights, 0);
  if (plan.daily_spend_per_person !== null && nights > 0) {
    add('daily_spend', new Decimal(plan.daily_spend_per_person).times(travellers).times(nights), undefined, plan.daily_spend_provenance);
  }
  for (const item of plan.cost_items) {
    let amount = new Decimal(item.amount).times(item.per_person ? travellers : 1);
    if (item.currency !== trip.currency) amount = amount.times(item.rate_to_trip_currency ?? 1);
    add('cost_items', amount, item.split_percent, item.provenance?.amount);
  }
  for (const item of plan.stops.flatMap((s) => s.activities ?? [])) {
    const amount = activityCost(trip, item);
    if (amount) add('activities', amount, item.split_percent, item.provenance?.price);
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
    estimates,
    estimated_durations: estimatedDurations,
    time: timeSplit(plan),
  };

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
