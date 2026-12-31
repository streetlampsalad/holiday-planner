// Two to four versions side by side (VER-7, LIST-6). No winner is picked.
import { stopActivities } from './activities.ts';
import { activityCost, summarise, type Summary } from './calc.ts';
import { chain, pairKey, type Pair } from './chain.ts';
import { Decimal } from 'decimal.js';
import { convert, isForeign, type Rates } from './money.ts';
import type { Leg, Plan, Trip } from './types.ts';

export interface LegInfo {
  from: string;
  to: string;
  modes: string[];
  duration_minutes: number | null;
  price_per_person: number | null;
  currency?: string;
  /** In the trip's currency, null when there is no rate. Left out when it is priced in it. */
  converted?: string | null;
  ticket?: string;
}
export interface PlaceCell {
  /** null when the place is not in this column at all, which is not the same as 0 nights. */
  nights: number | null;
  arrive: LegInfo[];
  leave: LegInfo[];
  planned: number | null;
  free: number | null;
  estimated: boolean;
  /** cost is in the trip's currency, null when it has no price (LIST-9). */
  activities: { name: string; days: number; cost: string | null; original: string | null; estimated_cost: boolean; highlight: boolean }[];
}
export interface PlaceRow {
  place: string;
  name: string;
  cells: PlaceCell[];
  differs: { nights: boolean; travel: boolean; activities: boolean };
}
export interface Comparison {
  columns: { key: string; title: string; summary: Summary; removed: Pair[]; added: Pair[] }[];
  places: PlaceRow[];
}
export interface Column {
  key: string;
  title: string;
  plan: Plan;
}

const norm = (name: string) => name.trim().toLocaleLowerCase('en');

export function compare(trip: Trip & { rates?: Rates }, columns: Column[]): Comparison {
  const nameOf = (id: string) => trip.places.find((p) => p.id === id)?.name ?? (id ? id : 'Home');
  const chains = columns.map((c) => chain(trip.home, c.plan));
  const ticketName = (plan: Plan, leg: Leg) => plan.tickets.find((t) => t.id === leg.ticket)?.name;
  const info = (plan: Plan, pair: Pair, leg: Leg): LegInfo => ({
    from: nameOf(pair[0]),
    to: nameOf(pair[1]),
    modes: leg.segments.map((s) => s.mode),
    duration_minutes: leg.duration_minutes,
    price_per_person: leg.ticket ? null : leg.price_per_person,
    ...(!leg.ticket && leg.price_per_person !== null && isForeign(trip, leg)
      ? { currency: leg.currency, converted: convert(trip, new Decimal(leg.price_per_person), leg)?.toFixed(2) ?? null } : {}),
    ticket: ticketName(plan, leg),
  });

  const ids = [...new Set(columns.flatMap((c) => c.plan.stops.map((s) => s.place)))];
  const places = ids.map((place): PlaceRow => {
    const cells = columns.map((column, c): PlaceCell => {
      const at = column.plan.stops.flatMap((s, i) => (s.place === place ? [i] : []));
      const stops = at.map((i) => column.plan.stops[i]);
      const items = stops.flatMap((s) => s.activities ?? []);
      const nights = stops.reduce((n, s) => n + s.nights, 0);
      const planned = items.reduce((n, a) => n + a.days, 0);
      return {
        nights: at.length ? nights : null,
        arrive: at.map((i) => info(column.plan, chains[c][i], column.plan.legs[i])),
        leave: at.map((i) => info(column.plan, chains[c][i + 1], column.plan.legs[i + 1])),
        planned: items.length ? planned : null,
        free: items.length ? nights - planned : null,
        estimated: stops.some((s) => stopActivities(s)?.estimated),
        activities: items.map((a) => ({ name: a.name, days: a.days, cost: activityCost(trip, a)?.toFixed(2) ?? null, original: isForeign(trip, a) && a.price !== undefined ? `${a.price} ${a.currency}` : null, estimated_cost: a.provenance?.[a.paid_total === undefined ? 'price' : 'paid_total']?.basis === 'estimate', highlight: false })),
      };
    });
    // Match activities with the first column by name; unmatched ones and changed times or costs stand out.
    let activitiesDiffer = false;
    for (const cell of cells.slice(1)) {
      const spare = [...cells[0].activities];
      for (const item of cell.activities) {
        const i = spare.findIndex((o) => norm(o.name) === norm(item.name));
        const match = i >= 0 ? spare.splice(i, 1)[0] : undefined;
        if (!match || match.days !== item.days || match.cost !== item.cost || match.original !== item.original) {
          item.highlight = true;
          if (match) match.highlight = true;
          activitiesDiffer = true;
        }
      }
      for (const item of spare) {
        item.highlight = true;
        activitiesDiffer = true;
      }
    }
    const same = (pick: (cell: PlaceCell) => unknown) => cells.every((cell) => JSON.stringify(pick(cell)) === JSON.stringify(pick(cells[0])));
    return {
      place,
      name: nameOf(place),
      cells,
      differs: { nights: !same((c) => c.nights), travel: !same((c) => [c.arrive, c.leave]), activities: activitiesDiffer },
    };
  });

  const only = (a: Pair[], b: Pair[]): Pair[] => {
    const spare = b.map(pairKey);
    return a.filter((pair) => {
      const i = spare.indexOf(pairKey(pair));
      if (i >= 0) spare.splice(i, 1);
      return i < 0;
    });
  };
  return {
    columns: columns.map((column, i) => ({
      key: column.key,
      title: column.title,
      summary: summarise(trip, column.plan),
      removed: only(chains[0], chains[i]),
      added: only(chains[i], chains[0]),
    })),
    places,
  };
}
