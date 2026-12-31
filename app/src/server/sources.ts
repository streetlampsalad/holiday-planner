// Where looked-up figures come from (specs/0011, WHEN-16). These four services, and the holiday data
// that comes with the app, are the only ones asked. Nothing is collected from anywhere else.
import { readFileSync } from 'node:fs';
import Holidays from 'date-holidays';
import { addDays } from '../core/calc.ts';
import type { CrowdLevel, ThemePark } from '../core/types.ts';
import { crowdLevels, monthlyWeather } from '../core/when.ts';

/** Asks an address for JSON. Tests give their own, so that they need no network. */
export type Net = (url: string) => Promise<{ status: number; body: unknown }>;

export const askTheNetwork: Net = async (url) => {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(60_000) });
  return { status: res.status, body: res.ok ? await res.json() : null };
};

/** The credit and link shown with a figure from each. */
export const SOURCES = {
  weather: 'https://open-meteo.com/',
  crowds: 'https://ec.europa.eu/eurostat/web/tourism/information-data',
  schools: 'https://www.openholidaysapi.org/',
  parks: 'https://www.themeparks.wiki/',
  bundled: 'date-holidays (CC BY-SA 3.0)',
};

async function json<T>(net: Net, url: string, who: string): Promise<T> {
  let answer: Awaited<ReturnType<Net>>;
  try {
    answer = await net(url);
  } catch {
    throw new Error(`Could not reach ${who}`);
  }
  if (answer.status === 429) throw new Error(`${who} has had its limit of requests for now`);
  if (answer.status !== 200) throw new Error(`${who} refused the request`);
  return answer.body as T;
}

// ---- Open-Meteo (WHEN-3) ----

export async function weather(net: Net, at: { lat: number; lon: number }, first: number, last: number) {
  // About a kilometre, which is finer than the data's grid and says no more than it needs to.
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${at.lat.toFixed(2)}&longitude=${at.lon.toFixed(2)}&start_date=${first}-01-01&end_date=${last}-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
  const { daily } = await json<{ daily: Parameters<typeof monthlyWeather>[0] }>(net, url, 'Open-Meteo');
  return monthlyWeather(daily);
}

// ---- Eurostat (WHEN-4) ----

const nuts = JSON.parse(readFileSync(new URL('./nuts2.json', import.meta.url), 'utf8')) as Record<string, string>;
export const regionName = (code: string) => nuts[code] ?? code;
/** Eurostat writes Greece and the United Kingdom its own way. */
export const regionsOf = (country: string) => {
  const prefix = { GR: 'EL', GB: 'UK' }[country] ?? country;
  return Object.entries(nuts).filter(([code]) => code.startsWith(prefix)).map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
};

interface Cube {
  id: string[];
  size: number[];
  value: Record<string, number>;
  dimension: Record<string, { category: { index: Record<string, number> } }>;
}

/** Each month of the latest year that has all twelve, against the busiest. */
export function crowdsFrom(cube: Cube): { year: number; levels: CrowdLevel[] } {
  const stride = (name: string) => cube.size.slice(cube.id.indexOf(name) + 1).reduce((a, b) => a * b, 1);
  const months = cube.dimension.month.category.index;
  const years = Object.entries(cube.dimension.time.category.index).sort(([a], [b]) => b.localeCompare(a));
  for (const [year, t] of years) {
    const nights = Array.from({ length: 12 }, (_, i) => cube.value[String(months[`M${String(i + 1).padStart(2, '0')}`] * stride('month') + t * stride('time'))]);
    if (nights.every((n) => typeof n === 'number')) return { year: Number(year), levels: crowdLevels(nights) };
  }
  throw new Error('Eurostat has no full year for that region');
}

export async function regionNights(net: Net, code: string) {
  const url = `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/tour_occ_nin2m?c_resid=TOTAL&nace_r2=I551-I553&unit=NR&geo=${encodeURIComponent(code)}&lastTimePeriod=3`;
  return crowdsFrom(await json<Cube>(net, url, 'Eurostat'));
}

// ---- holidays (WHEN-6) ----

export interface Holiday {
  kind: 'public_holiday' | 'school_holiday';
  name: string;
  from: string;
  to: string;
  source: string;
}

const countries = () => new Holidays().getCountries('en') as Record<string, string>;
const statesOf = (country: string) => (new Holidays().getStates(country, 'en') ?? {}) as Record<string, string>;
const open = (country: string, state?: string) => (state ? new Holidays(country, state) : new Holidays(country));
const hasSchool = (country: string, year: number, state?: string) => open(country, state).getHolidays(year, 'en').some((h) => h.type === 'school');

/** From the data that comes with the app, so it needs no network. */
export function publicHolidays(country: string, region: string | undefined, years: number[], type: 'public' | 'school' = 'public') {
  const given = region?.split('-')[1];
  const states = countries()[country] ? statesOf(country) : {};
  const state = given && states[given] ? given : undefined;
  const holidays: Holiday[] = [];
  if (countries()[country]) {
    const data = open(country, state);
    for (const year of years) {
      for (const h of data.getHolidays(year, 'en')) {
        if (h.type !== type) continue;
        const from = h.date.slice(0, 10);
        const length = Math.max(1, Math.round((h.end.getTime() - h.start.getTime()) / 86_400_000));
        holidays.push({ kind: type === 'public' ? 'public_holiday' : 'school_holiday', name: h.name, from, to: addDays(from, length - 1), source: SOURCES.bundled });
      }
    }
  }
  const regionsWithSchool = type === 'school' && !holidays.length && Object.keys(states).some((s) => hasSchool(country, years[0], s));
  return { holidays, regionsWithSchool, supported: Boolean(countries()[country]) };
}

/** The countries OpenHolidays covers, as it listed them on 31 December 2026. */
const OPEN_HOLIDAYS = 'AD AL AT BE BG BR BY CH CZ DE EE ES FR HR HU IE IT LI LT LU LV MC MD MT MX NL PL PT RO RS SE SI SK SM VA ZA'.split(' ');
export const openHolidaysCovers = (country: string) => OPEN_HOLIDAYS.includes(country);

interface OpenName { language: string; text: string }
const english = (names: OpenName[]) => (names.find((n) => n.language === 'EN') ?? names[0]).text;

export async function schoolHolidays(net: Net, country: string, region: string | undefined, years: number[]): Promise<Holiday[]> {
  const url = `https://openholidaysapi.org/SchoolHolidays?countryIsoCode=${country}&languageIsoCode=EN&validFrom=${years[0]}-01-01&validTo=${years.at(-1)}-12-31${region ? `&subdivisionCode=${encodeURIComponent(region)}` : ''}`;
  const found = await json<{ startDate: string; endDate: string; name: OpenName[]; nationwide?: boolean; subdivisions?: { code: string }[] }[]>(net, url, 'OpenHolidays');
  return found
    // Some regions are written inside others, such as BE-FR inside BE.
    .filter((h) => h.nationwide || (region !== undefined && (!h.subdivisions?.length || h.subdivisions.some((d) => d.code === region || region.startsWith(`${d.code}-`) || d.code.startsWith(`${region}-`)))))
    .map((h) => ({ kind: 'school_holiday', name: english(h.name), from: h.startDate, to: h.endDate, source: SOURCES.schools }));
}

/** The school holiday regions of a country, to choose from. */
export async function holidayRegions(net: Net, country: string): Promise<{ code: string; name: string }[]> {
  if (openHolidaysCovers(country)) {
    const found = await json<{ code: string; name: OpenName[] }[]>(net, `https://openholidaysapi.org/Subdivisions?countryIsoCode=${country}&languageIsoCode=EN`, 'OpenHolidays');
    return found.map((r) => ({ code: r.code, name: english(r.name) }));
  }
  if (!countries()[country]) return [];
  return Object.entries(statesOf(country)).map(([code, name]) => ({ code: `${country}-${code}`, name }));
}

// ---- ThemeParks.wiki (WHEN-7) ----

export interface ScheduleEntry {
  date: string;
  type: string;
  openingTime: string;
  closingTime: string;
  description?: string;
}

export async function parkSchedule(net: Net, park: string, month: string): Promise<ScheduleEntry[]> {
  const [year, number] = month.split('-');
  return (await json<{ schedule?: ScheduleEntry[] }>(net, `https://api.themeparks.wiki/v1/entity/${encodeURIComponent(park)}/schedule/${year}/${number}`, 'ThemeParks.wiki')).schedule ?? [];
}

let parks: { at: number; list: (ThemePark & { resort: string })[] } | undefined;

/** ThemeParks.wiki's parks whose name, or whose resort's, holds the words. */
export async function findParks(net: Net, query: string) {
  if (!parks || Date.now() - parks.at > 3_600_000) {
    const { destinations } = await json<{ destinations: { name: string; parks: ThemePark[] }[] }>(net, 'https://api.themeparks.wiki/v1/destinations', 'ThemeParks.wiki');
    parks = { at: Date.now(), list: destinations.flatMap((d) => d.parks.map((p) => ({ id: p.id, name: p.name, resort: d.name }))) };
  }
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return parks.list.filter((p) => `${p.name} ${p.resort}`.toLowerCase().includes(q)).slice(0, 20);
}
