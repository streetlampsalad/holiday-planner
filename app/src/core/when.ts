// What travelling in a period means for a plan (specs/0011). Plain functions: no database, no
// network. Nothing here refuses, hides or ranks a period (WHEN-1).
import { addDays, summarise, type Basics } from './calc.ts';
import type { CostLevel, CrowdLevel, DatedEntry, MonthConditions, Plan, Trip, WeatherLevel } from './types.ts';

export const FACTORS = ['weather', 'crowds', 'cost'] as const;
export type Factor = (typeof FACTORS)[number];
export type Level = WeatherLevel | CrowdLevel | CostLevel | 'unknown';
export const LEVELS = { weather: ['ideal', 'fair', 'poor'], crowds: ['quiet', 'moderate', 'busy'], cost: ['low', 'mid', 'high'] } as const;
const GOOD: Record<Factor, Level> = { weather: 'ideal', crowds: 'quiet', cost: 'low' };
const BAD: Record<Factor, Level> = { weather: 'poor', crowds: 'busy', cost: 'high' };

/** WHEN-2: the level follows from the numbers, unless one was set. */
export function weatherLevel(month: MonthConditions | undefined): WeatherLevel | 'unknown' {
  if (!month) return 'unknown';
  if (month.weather_level) return month.weather_level;
  const { avg_high_c: high, wet_days: wet } = month;
  if (high === undefined || wet === undefined) return 'unknown';
  if (high < 12 || high > 32 || wet > 12) return 'poor';
  return high >= 18 && high <= 28 && wet <= 6 ? 'ideal' : 'fair';
}

export const levelOf = (factor: Factor, month: MonthConditions | undefined): Level =>
  factor === 'weather' ? weatherLevel(month) : month?.[factor] ?? 'unknown';

const monthOf = (date: string) => Number(date.slice(5, 7));
const yearOf = (date: string) => Number(date.slice(0, 4));
const daysInMonth = (date: string) => new Date(Date.UTC(yearOf(date), monthOf(date), 0)).getUTCDate();

export function daysFrom(first: string, last: string): string[] {
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

export type Counts = Partial<Record<Level, number>>;
export interface PeriodStop {
  place: string;
  arrive: string;
  depart: string;
  weather: Counts;
  crowds: Counts;
  cost: Counts;
  /** The dated entries on each day from arrival to departure (WHEN-12). */
  days: { date: string; entries: DatedEntry[] }[];
  entries: DatedEntry[];
}
export type Point = { place: string; factor: Factor; nights: number } | { place: string; entry: DatedEntry };
export interface Period {
  departure: string;
  home_arrive: string;
  flight_price_per_person: number | null;
  /** Expected wet days on the nights whose weather is known, or null when none is (WHEN-8). */
  wet_days: number | null;
  stops: PeriodStop[];
  for: Point[];
  against: Point[];
  also_on: Point[];
  unknown_nights: Record<Factor, number>;
  /** Places whose holidays were not looked up for a year the stay touches (WHEN-6). */
  not_checked: string[];
  /** Each place and month stayed in with no crowd or cost level (WHEN-17). */
  missing_levels: { place: string; month: number; crowds: boolean; cost: boolean }[];
}

type Dated = Pick<Trip, 'home' | 'conditions' | 'dates' | 'fares' | 'holidays_checked'> & Basics;

const byDate = (a: DatedEntry, b: DatedEntry) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name);
const overlaps = (entry: DatedEntry, first: string, last: string) => entry.from <= last && entry.to >= first;

export function monthFor(trip: Pick<Trip, 'conditions'>, place: string, month: number): MonthConditions | undefined {
  return trip.conditions?.find((c) => c.place === place && c.month === month);
}

/** WHEN-8: a plan as it would be leaving on a date. */
export function period(trip: Dated, plan: Plan, departure: string): Period {
  const dated = summarise({ ...trip, start_date: departure }, { ...plan, start_date: departure });
  const entries = [...(trip.dates ?? [])].sort(byDate);
  const checked = (place: string, date: string) =>
    Boolean(trip.holidays_checked?.some((c) => c.place === place && c.year === yearOf(date) && c.school !== 'failed'));
  const result: Period = {
    departure,
    home_arrive: dated.home_arrive!,
    flight_price_per_person: trip.fares?.find((f) => f.month === monthOf(departure))?.price_per_person ?? null,
    wet_days: null,
    stops: [],
    for: [],
    against: [],
    also_on: [],
    unknown_nights: { weather: 0, crowds: 0, cost: 0 },
    not_checked: [],
    missing_levels: [],
  };
  const seen = new Set<string>();
  const unchecked = (place: string) => {
    if (!result.not_checked.includes(place)) result.not_checked.push(place);
  };
  const list = (entry: DatedEntry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    const side = entry.kind === 'quiet' || (entry.kind === 'event' && entry.wanted) ? result.for
      : entry.kind === 'event' ? result.also_on
      : result.against;
    side.push({ place: entry.place, entry });
  };
  const home = (date: string) => {
    if (!trip.home) return;
    for (const entry of entries) if (entry.place === trip.home && overlaps(entry, date, date)) list(entry);
    if (!checked(trip.home, date)) unchecked(trip.home);
  };

  home(departure);
  let wet = 0;
  let wetKnown = false;
  for (const stop of dated.stops!) {
    const here = entries.filter((e) => e.place === stop.place && overlaps(e, stop.arrive, stop.depart));
    const days = daysFrom(stop.arrive, stop.depart).map((date) => ({ date, entries: here.filter((e) => overlaps(e, date, date)) }));
    const counts: Record<Factor, Counts> = { weather: {}, crowds: {}, cost: {} };
    for (const { date } of days.slice(0, -1)) {
      const month = monthFor(trip, stop.place, monthOf(date));
      if (month?.wet_days !== undefined) {
        wet += month.wet_days / daysInMonth(date);
        wetKnown = true;
      }
      for (const factor of FACTORS) {
        const level = levelOf(factor, month);
        counts[factor][level] = (counts[factor][level] ?? 0) + 1;
        if (level === 'unknown') result.unknown_nights[factor] += 1;
      }
      const missing = { crowds: !month?.crowds, cost: !month?.cost };
      if ((missing.crowds || missing.cost) && !result.missing_levels.some((m) => m.place === stop.place && m.month === monthOf(date))) {
        result.missing_levels.push({ place: stop.place, month: monthOf(date), ...missing });
      }
    }
    result.stops.push({ place: stop.place, arrive: stop.arrive, depart: stop.depart, ...counts, days, entries: here });
    for (const factor of FACTORS) {
      for (const [side, level] of [[result.for, GOOD[factor]], [result.against, BAD[factor]]] as const) {
        const nights = counts[factor][level];
        if (nights) side.push({ place: stop.place, factor, nights });
      }
    }
    here.forEach(list);
    for (const { date } of days) if (!checked(stop.place, date)) unchecked(stop.place);
  }
  home(dated.home_arrive!);
  // A wanted event you are not there for counts against (WHEN-11).
  for (const entry of entries) if (entry.wanted && !seen.has(entry.id)) result.against.push({ place: entry.place, entry });
  result.wet_days = wetKnown ? Math.round(wet * 10) / 10 : null;
  return result;
}

/** WHEN-10: all twelve months in calendar order, on the 15th of each. */
export const yearDates = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-15`);

/** WHEN-11: the departure dates that put you at a wanted event's place on one of its days. */
export function wantedDates(trip: Dated, plan: Plan, entry: DatedEntry): string[] {
  // Where each stop falls, in days after leaving, whatever the date.
  const origin = '2000-01-01';
  const dated = summarise({ ...trip, start_date: origin }, { ...plan, start_date: origin });
  const after = (date: string) => Math.round((Date.parse(date) - Date.parse(origin)) / 86_400_000);
  const spans = dated.stops!.filter((s) => s.place === entry.place).map((s) => [after(s.arrive), after(s.depart)]);
  if (entry.place === trip.home) spans.push([0, 0], [after(dated.home_arrive!), after(dated.home_arrive!)]);
  const departures = new Set<string>();
  for (const [arrive, depart] of spans) {
    for (const day of daysFrom(addDays(entry.from, -depart), addDays(entry.to, -arrive))) departures.add(day);
  }
  return [...departures].sort();
}

/** WHEN-3: monthly averages from daily figures. A wet day has at least 5 mm. */
export function monthlyWeather(daily: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_sum: (number | null)[] }) {
  const months = new Map<number, { years: Set<string>; high: number[]; low: number[]; wet: number }>();
  daily.time.forEach((date, i) => {
    const [high, low, rain] = [daily.temperature_2m_max[i], daily.temperature_2m_min[i], daily.precipitation_sum[i]];
    if (high === null || low === null || rain === null) return;
    const month = months.get(monthOf(date)) ?? { years: new Set<string>(), high: [], low: [], wet: 0 };
    months.set(monthOf(date), month);
    month.years.add(date.slice(0, 4));
    month.high.push(high);
    month.low.push(low);
    if (rain >= 5) month.wet += 1;
  });
  const one = (value: number) => Math.round(value * 10) / 10;
  const mean = (values: number[]) => one(values.reduce((a, b) => a + b, 0) / values.length);
  return new Map([...months].map(([month, m]) => [month, { avg_high_c: mean(m.high), avg_low_c: mean(m.low), wet_days: one(m.wet / m.years.size) }]));
}

/** WHEN-4: each month against the busiest one. */
export function crowdLevels(nights: number[]): CrowdLevel[] {
  const most = Math.max(...nights);
  return nights.map((n) => (n >= 0.75 * most ? 'busy' : n <= 0.4 * most ? 'quiet' : 'moderate'));
}
