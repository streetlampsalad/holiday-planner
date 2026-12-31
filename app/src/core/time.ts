// How a trip's time divides into travelling, awake in places and asleep (specs/0015).
import type { Plan } from './types.ts';

const DAY = 24 * 60;
const SLEEP = 8 * 60;

export interface TimeSplit {
  /** From leaving home to arriving back. */
  trip_minutes: number;
  travel_minutes: number;
  /** null when it cannot be known yet: a travel time is missing, or the travel does not fit (TIME-5). */
  awake_minutes: number | null;
  asleep_minutes: number;
  /** Travelling as a share of waking time, in whole percent. */
  travel_share_percent: number | null;
  /** Legs with a flight that do not say how much of their time is spent outside the plane (TIME-4). */
  flights_without_extra: number;
  /** The time of day of leaving or getting home is not known, or a travel time is an estimate. */
  approximate: boolean;
}

const minuteOfDay = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

export function timeSplit(plan: Plan): TimeSplit {
  const inPlaces = plan.stops.reduce((n, s) => n + s.nights, 0);
  const away = inPlaces + plan.legs.reduce((n, l) => n + l.transit_nights, 0);
  const travel = plan.legs.reduce((n, l) => n + (l.duration_minutes ?? 0), 0);
  // Both clocks are at home, so time zones do not come into it (TIME-2).
  const timed = Boolean(plan.leave_home_at && plan.get_home_at);
  const trip = away * DAY + (timed ? minuteOfDay(plan.get_home_at!) - minuteOfDay(plan.leave_home_at!) : 0);
  const asleep = inPlaces * SLEEP;
  const rest = trip - travel - asleep;
  const known = trip > 0 && rest >= 0 && plan.legs.every((l) => l.duration_minutes !== null);
  const waking = travel + rest;
  return {
    trip_minutes: trip,
    travel_minutes: travel,
    awake_minutes: known ? rest : null,
    asleep_minutes: asleep,
    travel_share_percent: known && waking > 0 ? Math.round((100 * travel) / waking) : null,
    flights_without_extra: plan.legs.filter((l) => l.extra_minutes === undefined && l.segments.some((s) => s.mode === 'flight')).length,
    approximate: !timed || plan.legs.some((l) => l.provenance?.duration_minutes?.basis === 'estimate'),
  };
}
