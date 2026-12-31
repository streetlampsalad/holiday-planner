// Weather, crowd figures, holidays and park hours looked up (specs/0011, WHEN-3, 4, 6 and 7). Each
// gathers first, which may use the network, and then changes the trip in one transaction. The only
// addresses asked are those of the four services in sources.ts (WHEN-16).
import { z } from 'zod';
import { addDays, summarise } from '../../core/calc.ts';
import type { CrowdLevel, Place, Trip } from '../../core/types.ts';
import { daysFrom } from '../../core/when.ts';
import { fail } from '../errors.ts';
import { nearestCountry } from '../places.ts';
import * as s from '../schemas.ts';
import { openHolidaysCovers, parkSchedule, publicHolidays, regionName, regionNights, schoolHolidays, SOURCES, weather, type Holiday, type Net, type ScheduleEntry } from '../sources.ts';
import { getPlace, isTyped, type Ctx } from './context.ts';
import { addEntry, monthRecord, placeIn, sameEntry } from './conditions.ts';
import { latest } from './draft.ts';

export interface LookupAction {
  input: z.ZodObject;
  gather(trip: Trip, input: never, net: Net, now: Date): Promise<unknown>;
  run(ctx: Ctx, trip: Trip, input: never, gathered: never): { summary: string; [key: string]: unknown };
}
function lookup<T extends z.ZodRawShape, G>(
  shape: T,
  gather: (trip: Trip, input: z.infer<z.ZodObject<T>>, net: Net, now: Date) => Promise<G>,
  run: (ctx: Ctx, trip: Trip, input: z.infer<z.ZodObject<T>>, gathered: G) => { summary: string; [key: string]: unknown },
): LookupAction {
  return { input: z.strictObject(shape), gather: gather as LookupAction['gather'], run: run as LookupAction['run'] };
}

const placeList = z.array(s.name).min(1).max(100).optional().describe('Place ids; every place stayed at when left out');
const today = (now: Date) => now.toISOString().slice(0, 10);

/** Each option's plan as it is on screen. */
const plans = (trip: Trip) => trip.options.map((o) => o.draft?.plan ?? latest(o)!);

/** The places stayed at, or those asked for. */
function targets(trip: Trip, ids: string[] | undefined, home = false): Place[] {
  if (ids) return ids.map((id) => getPlace(trip, placeIn(trip, id)));
  const used = new Set(plans(trip).flatMap((p) => p.stops.filter((st) => st.nights > 0).map((st) => st.place)));
  if (home && trip.home) used.add(trip.home);
  return trip.places.filter((p) => used.has(p.id));
}
const list = (names: string[]) => names.join(', ');

// ---- weather ----

const weatherLookup = lookup(
  { places: placeList, again: z.boolean().optional().describe('Fetch again for places already done') },
  async (trip, input, net, now) => {
    // Once is enough: the figures are kept (WHEN-3).
    const wanted = targets(trip, input.places).filter((p) => input.again || !trip.conditions?.some((c) => c.place === p.id && c.weather_years));
    const last = now.getUTCFullYear() - 1;
    const got: { place: string; months: Awaited<ReturnType<typeof weather>> }[] = [];
    let problem = '';
    // One place at a time, and no more once refused.
    for (const place of wanted) {
      try {
        got.push({ place: place.id, months: await weather(net, place, last - 9, last) });
      } catch (error) {
        problem = (error as Error).message;
        break;
      }
    }
    return { got, left: wanted.slice(got.length).map((p) => p.name), years: [last - 9, last] as [number, number], problem };
  },
  (ctx, trip, _input, { got, left, years, problem }) => {
    const done: string[] = [];
    for (const { place, months } of got) {
      const found = trip.places.find((p) => p.id === place);
      if (!found) continue;
      done.push(found.name);
      for (const [month, figures] of months) {
        const record = monthRecord(trip, place, month);
        for (const field of ['avg_high_c', 'avg_low_c', 'wet_days'] as const) {
          // What was typed by hand stays (WHEN-2).
          if (record[field] !== undefined && isTyped(record.provenance?.[field])) continue;
          record[field] = figures[field];
          record.provenance = { ...record.provenance, [field]: { basis: 'sourced', source: SOURCES.weather, checked_on: today(ctx.now) } };
        }
        record.weather_years = years;
      }
    }
    const summary = [
      done.length ? `Weather for ${list(done)}, the average of ${years[0]} to ${years[1]}, from Open-Meteo` : '',
      left.length ? `${problem}. Still to do: ${list(left)}` : '',
      !done.length && !left.length ? 'Every place already has its weather' : '',
    ].filter(Boolean).join('. ');
    return { summary, done, not_done: left };
  },
);

// ---- crowds ----

const crowdLookup = lookup(
  { places: placeList },
  async (trip, input, net) => {
    const wanted = targets(trip, input.places);
    const got: { place: string; region: string; year: number; levels: CrowdLevel[] }[] = [];
    const left: string[] = [];
    let problem = '';
    // Places in one region share its answer, so it is asked for once.
    const regions = new Map<string, Awaited<ReturnType<typeof regionNights>>>();
    for (const place of wanted.filter((p) => p.statistical_region)) {
      const code = place.statistical_region!;
      try {
        if (problem) throw new Error(problem);
        const found = regions.get(code) ?? await regionNights(net, code);
        regions.set(code, found);
        got.push({ place: place.id, region: regionName(code), ...found });
      } catch (error) {
        problem = (error as Error).message;
        left.push(place.name);
      }
    }
    return { got, left, problem, no_region: wanted.filter((p) => !p.statistical_region).map((p) => p.name) };
  },
  (ctx, trip, _input, { got, left, problem, no_region }) => {
    const done: string[] = [];
    for (const { place, region, year, levels } of got) {
      const found = trip.places.find((p) => p.id === place);
      if (!found) continue;
      done.push(`${found.name} (${region}, ${year})`);
      levels.forEach((level, i) => {
        const record = monthRecord(trip, place, i + 1);
        if (record.crowds !== undefined && isTyped(record.provenance?.crowds)) return;
        record.crowds = level;
        record.provenance = { ...record.provenance, crowds: { basis: 'sourced', source: SOURCES.crowds, checked_on: today(ctx.now) } };
        record.crowds_from = { region, year };
      });
    }
    const summary = [
      done.length ? `Crowd levels from Eurostat for ${list(done)}` : '',
      left.length ? `${problem}. Still to do: ${list(left)}` : '',
      no_region.length ? `No statistical region chosen for ${list(no_region)}` : '',
    ].filter(Boolean).join('. ') || 'No places to look up';
    return { summary, done, not_done: left, no_region };
  },
);

// ---- holidays ----

/** The years the stays of any option touch, going by their departure dates. */
function yearsOfStays(trip: Trip): number[] {
  const years = new Set<number>();
  for (const plan of plans(trip)) {
    const summary = summarise(trip, plan);
    const first = plan.start_date ?? trip.start_date;
    if (!first || !summary.home_arrive) continue;
    for (let year = Number(first.slice(0, 4)); year <= Number(summary.home_arrive.slice(0, 4)); year += 1) years.add(year);
  }
  return [...years].sort();
}

const holidayLookup = lookup(
  { places: placeList, years: z.array(z.number().int().min(2000).max(2100)).min(1).max(3).optional().describe('The years; those the departure dates touch when left out') },
  async (trip, input, net) => {
    const years = [...(input.years ?? yearsOfStays(trip))].sort();
    if (!years.length) fail('Give the years, or set a departure date first');
    const places = targets(trip, input.places, true);
    const got: { place: string; country: string; holidays: Holiday[]; school: Record<number, 'found' | 'no_source' | 'no_region' | 'failed'> }[] = [];
    const noCountry: string[] = [];
    let problem = '';
    for (const place of places) {
      const country = place.country ?? nearestCountry(place.lat, place.lon);
      if (!country) {
        noCountry.push(place.name);
        continue;
      }
      const holidays = publicHolidays(country, place.school_region, years);
      if (!holidays.supported) {
        noCountry.push(place.name);
        continue;
      }
      let school: Holiday[] = [];
      let status: 'found' | 'no_source' | 'no_region' | 'failed';
      if (openHolidaysCovers(country)) {
        try {
          school = await schoolHolidays(net, country, place.school_region, years);
          // Without a region only the nationwide ones can be told apart.
          status = place.school_region ? 'found' : 'no_region';
        } catch (error) {
          problem = (error as Error).message;
          status = 'failed';
        }
      } else {
        const bundled = publicHolidays(country, place.school_region, years, 'school');
        school = bundled.holidays;
        status = school.length ? 'found' : bundled.regionsWithSchool && !place.school_region ? 'no_region' : 'no_source';
      }
      got.push({ place: place.id, country, holidays: [...holidays.holidays, ...school], school: Object.fromEntries(years.map((y) => [y, status])) });
    }
    return { got, noCountry, years, problem };
  },
  (ctx, trip, _input, { got, noCountry, years, problem }) => {
    let added = 0;
    const done: string[] = [];
    const without: Record<'no_source' | 'no_region' | 'failed', string[]> = { no_source: [], no_region: [], failed: [] };
    for (const { place, country, holidays, school } of got) {
      const found = trip.places.find((p) => p.id === place);
      if (!found) continue;
      found.country ??= country;
      done.push(found.name);
      for (const holiday of holidays) {
        const entry = { place, kind: holiday.kind, name: holiday.name, from: holiday.from, to: holiday.to };
        if (trip.dates?.some((d) => sameEntry(d, entry))) continue;
        addEntry(trip, { ...entry, provenance: { basis: 'sourced', source: holiday.source, checked_on: today(ctx.now) } });
        added += 1;
      }
      for (const year of years) {
        const id = `${place}:${year}`;
        trip.holidays_checked = [...(trip.holidays_checked ?? []).filter((c) => c.id !== id), { id, place, year, school: school[year] }];
      }
      const status = school[years[0]];
      if (status !== 'found') without[status].push(found.name);
    }
    const summary = [
      done.length ? `${added} holidays added for ${list(done)}, ${years.join(' and ')}` : '',
      without.no_source.length ? `No source for school holidays at ${list(without.no_source)}: add them by hand` : '',
      without.no_region.length ? `Choose a school holiday region for ${list(without.no_region)}` : '',
      without.failed.length ? `${problem}. School holidays still to do for ${list(without.failed)}` : '',
      noCountry.length ? `No country with holiday data for ${list(noCountry)}` : '',
    ].filter(Boolean).join('. ') || 'No places to look up';
    return { summary, added };
  },
);

// ---- theme park hours ----

const time = (stamp: string) => stamp.slice(11, 16);

const parkLookup = lookup(
  { place: s.name.describe('The place id the park is at'), park: z.uuid().describe('The park id from search_parks'), name: s.name.describe('The park\'s name'), from: s.isoDate, to: s.isoDate },
  async (trip, input, net) => {
    placeIn(trip, input.place);
    if (input.to < input.from) fail('The last day is before the first');
    if (input.to > addDays(input.from, 62)) fail('Ask for two months at most');
    const months = [...new Set(daysFrom(input.from, input.to).map((d) => d.slice(0, 7)))];
    const entries: ScheduleEntry[] = [];
    try {
      for (const month of months) entries.push(...await parkSchedule(net, input.park, month));
      // Whether the last days are shut or not yet published shows in what comes after them.
      if (!entries.some((e) => e.date >= input.to && e.type === 'OPERATING')) {
        const after = addDays(`${months.at(-1)}-28`, 7).slice(0, 7);
        entries.push(...await parkSchedule(net, input.park, after));
      }
    } catch (error) {
      return { entries: null, problem: (error as Error).message };
    }
    return { entries, problem: '' };
  },
  (ctx, trip, input, { entries, problem }) => {
    if (!entries) return { summary: problem };
    const place = placeIn(trip, input.place);
    const park = { id: input.park, name: input.name };
    const lastPublished = entries.filter((e) => e.type === 'OPERATING').map((e) => e.date).sort().at(-1) ?? '';
    const days = daysFrom(input.from, input.to).map((date) => {
      const open = entries.find((e) => e.date === date && e.type === 'OPERATING');
      const special = entries.filter((e) => e.date === date && e.type === 'TICKETED_EVENT');
      const event = special.map((e) => `${e.description || 'Ticketed event'} from ${time(e.openingTime)}`).join(', ');
      if (open) return { date, opens: time(open.openingTime), closes: time(open.closingTime), ...(event ? { event } : {}) };
      return date < lastPublished ? { date, closed: true } : { date };
    });
    const id = `${place}:${park.id}`;
    const before = trip.parks?.find((p) => p.id === id);
    const kept = (before?.days ?? []).filter((d) => d.date < input.from || d.date > input.to);
    trip.parks = [...(trip.parks ?? []).filter((p) => p.id !== id), { id, place, park, checked_on: today(ctx.now), days: [...kept, ...days].sort((a, b) => a.date.localeCompare(b.date)) }];

    // A shut day is a `closed` entry, and stops being one when the park says it is open.
    const shut = new Set(days.filter((d) => 'closed' in d).map((d) => d.date));
    const open = new Set(days.filter((d) => 'opens' in d).map((d) => d.date));
    trip.dates = (trip.dates ?? []).filter((d) => !(d.kind === 'closed' && d.park?.id === park.id && d.place === place && d.provenance?.basis === 'sourced' && open.has(d.from)));
    for (const date of shut) {
      const entry = { place, kind: 'closed' as const, name: `${park.name} is closed`, from: date, to: date };
      if (!trip.dates.some((d) => sameEntry(d, entry))) addEntry(trip, { ...entry, about: park.name, park, provenance: { basis: 'sourced', source: SOURCES.parks, checked_on: today(ctx.now) } });
    }
    const unpublished = days.filter((d) => !('opens' in d) && !('closed' in d)).length;
    return { summary: `Hours for ${park.name}: ${open.size} days open, ${shut.size} closed${unpublished ? `, ${unpublished} not published yet` : ''}` };
  },
);

export const lookupActions: Record<string, LookupAction> = {
  'conditions.get_weather': weatherLookup,
  'conditions.get_crowds': crowdLookup,
  'conditions.get_holidays': holidayLookup,
  'conditions.get_park_hours': parkLookup,
};
