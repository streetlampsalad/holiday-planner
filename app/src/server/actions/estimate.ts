// Puts the app's own estimates where a plan has no figure (specs/0012). They never replace a figure
// the person or the assistant gave.
import { chain } from '../../core/chain.ts';
import { dailySpend, fare, kilometres, nightlyRate, type Estimate } from '../../core/estimates.ts';
import type { Figures, Plan, Priced, Provenance, Segment, Stop, Ticket, TransportOption, Trip } from '../../core/types.ts';
import { areaAt } from '../estimates.ts';
import { sameTransport } from '../exchange.ts';
import { setDailySpendPrice, setProvenance } from './context.ts';

/** Whether a figure is an estimate the app made. */
export const isApps = (target: { provenance?: Figures }, field: string) => target.provenance?.[field]?.made_by === 'app';

const provenance = (estimate: Estimate): Provenance => ({ basis: 'estimate', made_by: 'app', source: estimate.source });
const priceOf = (trip: Trip, estimate: Estimate): Priced => (estimate.currency === trip.currency ? {} : { currency: estimate.currency });
const placeOf = (trip: Trip, id: string) => trip.places.find((p) => p.id === id);
const areaOf = (trip: Trip, stop: Stop) => {
  const place = placeOf(trip, stop.place);
  return place ? areaAt(place) : null;
};

function put<K extends 'nightly_rate' | 'price_per_person'>(trip: Trip, target: Priced & { provenance?: Figures } & Record<K, number | null>, field: K, estimate: Estimate | null): boolean {
  (target as Record<K, number | null>)[field] = estimate?.amount ?? null;
  delete target.currency;
  delete target.rate_to_trip_currency;
  if (estimate) Object.assign(target, priceOf(trip, estimate));
  setProvenance(target, field, estimate ? provenance(estimate) : undefined);
  return estimate !== null;
}

export function clearDailySpend(stop: Stop): void {
  delete stop.daily_spend_per_person;
  setDailySpendPrice(stop, {});
  setProvenance(stop, 'daily_spend_per_person', undefined);
}

/** The app's estimate for how they will live there (EST-2). False when it has no figures for the place. */
export function estimateDailySpend(trip: Trip, stop: Stop): boolean {
  const area = areaOf(trip, stop);
  clearDailySpend(stop);
  if (!area) return false;
  const estimate = dailySpend(area, stop.daily_style);
  stop.daily_spend_per_person = estimate.amount;
  setDailySpendPrice(stop, priceOf(trip, estimate));
  setProvenance(stop, 'daily_spend_per_person', provenance(estimate));
  return true;
}

function estimateNightlyRate(trip: Trip, stop: Stop): boolean {
  const area = areaOf(trip, stop);
  return put(trip, stop, 'nightly_rate', area && nightlyRate(area, trip.travellers.length));
}

/** Fills in what a stop has no figure for, and says how many that was (EST-3). */
export function estimateStop(trip: Trip, plan: Plan, stop: Stop): number {
  let count = 0;
  if (stop.nightly_rate === null && estimateNightlyRate(trip, stop)) count += 1;
  if (stop.daily_spend_per_person === undefined && plan.daily_spend_per_person === null && estimateDailySpend(trip, stop)) count += 1;
  return count;
}

/** After a stop's place changed: only the app's own estimates are worked out again (EST-4). */
export function estimateAgain(trip: Trip, stop: Stop): void {
  if (isApps(stop, 'nightly_rate')) estimateNightlyRate(trip, stop);
  if (isApps(stop, 'daily_spend_per_person')) estimateDailySpend(trip, stop);
}

export function estimateFare(trip: Trip, target: Priced & { price_per_person: number | null; provenance?: Figures }, segments: Segment[]): boolean {
  const parts = segments.flatMap(({ mode, from, to }) => {
    const [a, b] = [placeOf(trip, from), placeOf(trip, to)];
    return a && b ? [{ mode, km: kilometres(a, b) }] : [];
  });
  return put(trip, target, 'price_per_person', parts.length && parts.length === segments.length ? fare(parts) : null);
}

/** A ticket is taken to be a flight for each leg it covers (EST-6). */
export function estimateTicket(trip: Trip, plan: Plan, ticket: Ticket): boolean {
  const legs = chain(trip.home, plan).filter((_, i) => plan.legs[i].ticket === ticket.id);
  return estimateFare(trip, ticket, legs.map(([from, to]) => ({ mode: 'flight', from, to })));
}

/** Fills in every blank price in a plan that the app can estimate, and says how many (EST-3). */
export function fillEstimates(trip: Trip, plan: Plan): number {
  let count = 0;
  for (const stop of plan.stops) count += estimateStop(trip, plan, stop);
  for (const leg of plan.legs) {
    if (leg.price_per_person !== null || !leg.segments.length || leg.ticket) continue;
    // The way it chose gets the same figure, so that the two still match.
    const chosen: TransportOption | undefined = trip.shortlist.find((o) => o.id === leg.option && sameTransport(o, leg));
    if (!estimateFare(trip, leg, leg.segments)) continue;
    if (chosen) estimateFare(trip, chosen, chosen.segments);
    count += 1;
  }
  for (const ticket of plan.tickets) if (ticket.price_per_person === null && estimateTicket(trip, plan, ticket)) count += 1;
  return count;
}
