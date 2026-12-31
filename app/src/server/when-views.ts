// What the screens and an assistant read about when to go (specs/0011). Worked out here, never stored.
import type { DatedEntry, Plan, Trip } from '../core/types.ts';
import { FACTORS, monthFor, period, wantedDates, yearDates, type Factor, type Period, type Point } from '../core/when.ts';
import { isTyped } from './actions/context.ts';
import { ActionError } from './errors.ts';

const nameOf = (trip: Trip, id: string) => trip.places.find((p) => p.id === id)?.name ?? 'Home';
const weekday = (date: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** A crowd or cost level nobody typed is a rough guide (WHEN-17). */
function rough(trip: Trip, place: string, dates: string[], factor: Factor) {
  if (factor === 'weather') return false;
  return dates.some((date) => {
    const month = monthFor(trip, place, Number(date.slice(5, 7)));
    return month?.[factor] !== undefined && !isTyped(month.provenance?.[factor]);
  });
}

const entryView = (trip: Trip, entry: DatedEntry) => ({ ...entry, place_name: nameOf(trip, entry.place) });
/** A reason for or against: a number of nights at a level, or a dated entry. */
export type PointView = { place: string; name: string } & (
  | { entry: ReturnType<typeof entryView>; factor?: undefined }
  | { entry?: undefined; factor: Factor; nights: number; rough: boolean }
);

function periodView(trip: Trip, source: Period) {
  const nights = (place: string) => source.stops.filter((s) => s.place === place).flatMap((s) => s.days.slice(0, -1).map((d) => d.date));
  const point = (p: Point): PointView => ('entry' in p
    ? { place: p.place, name: nameOf(trip, p.place), entry: entryView(trip, p.entry) }
    : { ...p, name: nameOf(trip, p.place), rough: rough(trip, p.place, nights(p.place), p.factor) });
  return {
    ...source,
    stops: source.stops.map((stop) => {
      const stayed = stop.days.slice(0, -1).map((d) => d.date);
      return {
        ...stop,
        name: nameOf(trip, stop.place),
        rough: Object.fromEntries(FACTORS.map((f) => [f, rough(trip, stop.place, stayed, f)])) as Record<Factor, boolean>,
        entries: stop.entries.map((e) => entryView(trip, e)),
        days: stop.days.map(({ date, entries }) => ({
          date,
          weekday: weekday(date),
          entries: entries.map((e) => entryView(trip, e)),
          parks: (trip.parks ?? []).filter((p) => p.place === stop.place).map((p) => {
            const found = p.days.find((d) => d.date === date);
            const hours = found?.closed ? 'closed' : found?.opens ? `${found.opens} to ${found.closes}${found.event ? `; ${found.event}` : ''}` : 'not published yet';
            return { id: p.park.id, name: p.park.name, hours };
          }),
        })),
      };
    }),
    for: source.for.map(point),
    against: source.against.map(point),
    also_on: source.also_on.map(point),
    not_checked: source.not_checked.map((place) => ({ place, name: nameOf(trip, place) })),
    /** Places whose holidays were looked up, where no source has their school holidays (WHEN-6). */
    no_school_source: [...new Set((trip.holidays_checked ?? []).filter((c) => c.school === 'no_source' && source.stops.some((s) => s.place === c.place)).map((c) => nameOf(trip, c.place)))],
    missing_levels: source.missing_levels.map((m) => ({ ...m, name: nameOf(trip, m.place) })),
  };
}
export type PeriodView = ReturnType<typeof periodView>;

const startOf = (trip: Trip, plan: Plan) => plan.start_date ?? trip.start_date;

export function periodsView(trip: Trip, plan: Plan, asked: string[]) {
  const given = asked.length ? asked : [startOf(trip, plan)].filter(Boolean) as string[];
  if (given.length > 4) throw new ActionError('Compare two to four dates');
  if (given.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) throw new ActionError('A date looks like 2027-05-14');
  return { start_date: startOf(trip, plan), periods: given.map((date) => periodView(trip, period(trip, plan, date))) };
}
export type PeriodsView = ReturnType<typeof periodsView>;

/** WHEN-10: the plan's stops against the twelve departure months. */
export function yearView(trip: Trip, plan: Plan, asked: number | null) {
  const start = startOf(trip, plan);
  const year = asked ?? (start ? Number(start.slice(0, 4)) : new Date().getUTCFullYear() + 1);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ActionError('Give a year such as 2027');
  const months = yearDates(year).map((date) => periodView(trip, period(trip, plan, date)));
  return {
    year,
    rows: plan.stops.map((stop, i) => ({
      place: stop.place,
      name: nameOf(trip, stop.place),
      cells: months.map((m) => {
        const found = m.stops[i];
        return { arrive: found.arrive, depart: found.depart, weather: found.weather, crowds: found.crowds, cost: found.cost, rough: found.rough, entries: found.entries.map((e) => e.name) };
      }),
    })),
    months: months.map((m) => ({
      departure: m.departure,
      flight_price_per_person: m.flight_price_per_person,
      wet_days: m.wet_days,
      totals: Object.fromEntries(FACTORS.map((f) => [f, m.stops.reduce<Record<string, number>>((sum, s) => {
        for (const [level, n] of Object.entries(s[f])) sum[level] = (sum[level] ?? 0) + n;
        return sum;
      }, {})])) as Record<Factor, Record<string, number>>,
    })),
  };
}
export type YearView = ReturnType<typeof yearView>;

/** WHEN-11: the dates that get you to each wanted event, with what each would mean. */
export function wantedView(trip: Trip, plan: Plan) {
  return (trip.dates ?? []).filter((d) => d.wanted).map((entry) => ({
    entry: entryView(trip, entry),
    departures: wantedDates(trip, plan, entry).map((date) => {
      const found = period(trip, plan, date);
      const count = (factor: Factor, level: string) => found.stops.reduce((n, s) => n + (s[factor][level as 'poor'] ?? 0), 0);
      const holidays = new Set(found.against.flatMap((p) => ('entry' in p && p.entry.kind.endsWith('holiday') ? [p.entry.id] : [])));
      return { date, weekday: weekday(date), poor: count('weather', 'poor'), busy: count('crowds', 'busy'), high: count('cost', 'high'), holidays: holidays.size };
    }),
  }));
}
export type WantedView = ReturnType<typeof wantedView>;
