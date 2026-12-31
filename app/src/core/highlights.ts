// The big things of a trip (specs/0008, LIST-10): activities marked as highlights, and journeys that
// are an experience of their own, named on their legs.
import { chain } from './chain.ts';
import type { Plan } from './types.ts';

export interface Journey {
  name: string;
  /** Legs, from 0. Neighbouring legs with one name are one journey. */
  first: number;
  last: number;
  /** Places. */
  from: string;
  to: string;
  /** The place its photo goes with: where it ends, or where it starts when home has no place. */
  place: string;
}

export function journeys(home: string | null, plan: Pick<Plan, 'stops' | 'legs'>): Journey[] {
  const pairs = chain(home, plan);
  const found: Journey[] = [];
  plan.legs.forEach((leg, i) => {
    if (!leg.highlight) return;
    const [from, to] = pairs[i];
    const before = found.at(-1);
    if (before && before.name === leg.highlight && before.last === i - 1) Object.assign(before, { last: i, to, place: to || before.from });
    else found.push({ name: leg.highlight, first: i, last: i, from, to, place: to || from });
  });
  return found.filter((j) => j.place);
}
