// A version is a chain: home, each stop, home again, with one leg between neighbours (DATA-1).
import { emptyLeg, type Leg, type Plan } from './types.ts';

export type Pair = [string, string];

export function chain(home: string | null, plan: Pick<Plan, 'stops'>): Pair[] {
  const ids = [home ?? '', ...plan.stops.map((s) => s.place), home ?? ''];
  return ids.slice(1).map((to, i) => [ids[i], to]);
}

export const pairKey = ([from, to]: Pair): string => `${from}>${to}`;

/**
 * Rebuilds the legs after stops or home changed. A leg whose two places are unchanged keeps its
 * choice; a leg between a new pair starts with none (PLAN-7). A ticket comes back with its pair.
 */
export function relink(plan: Plan, before: Pair[], home: string | null): void {
  const kept = new Map<string, Leg[]>();
  before.forEach((pair, i) => {
    const key = pairKey(pair);
    kept.set(key, [...(kept.get(key) ?? []), plan.legs[i]]);
  });
  const legs = chain(home, plan).map((pair) => ({ pair, leg: kept.get(pairKey(pair))?.shift() }));
  plan.legs = legs.map(({ leg }) => leg ?? emptyLeg());
  for (const ticket of plan.tickets) {
    const wanted = (ticket.pairs ?? []).map(pairKey);
    legs.forEach(({ pair, leg }, i) => {
      if (!leg && wanted.includes(pairKey(pair))) plan.legs[i].ticket = ticket.id;
    });
  }
}

/** Tickets whose marked legs are no longer all there (PLAN-8). */
export function brokenTickets(home: string | null, plan: Plan): Plan['tickets'] {
  const pairs = chain(home, plan);
  return plan.tickets.filter((ticket) => {
    const covered = pairs.filter((_, i) => plan.legs[i].ticket === ticket.id).map(pairKey);
    const wanted = (ticket.pairs ?? []).map(pairKey);
    return covered.length === 0 || wanted.some((key) => !covered.includes(key));
  });
}
