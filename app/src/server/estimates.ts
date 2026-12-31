// Where a place is and what it costs there, from figures bundled with the app (specs/0012).
import { readFileSync } from 'node:fs';
import { kilometres, type Area, type Group } from '../core/estimates.ts';
import { countryAt } from './places.ts';

const read = <T>(file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as T;
/** Countries by cost group, from TD 2026/4. A country it does not list is in group 3. */
const groups = new Map(Object.entries(read<Record<string, string[]>>('./costs-groups.json')).flatMap(([group, codes]) => codes.map((code) => [code, Number(group) as Group] as const)));
/** Name, latitude, longitude, daily meals and average hotel rate in USD. */
const usCities = read<[string, number, number, number, number][]>('./costs-us.json');
const US_STANDARD = { meals: 68, hotel: 113 };
const US_CITY_REACH_KM = 60;
/** West of this the USA is Alaska and Hawaii, which the USA table leaves out. */
const MAINLAND_WEST = -130;

/** How the bundled figures describe a position, or null when the country cannot be told. */
export function areaAt(spot: { lat: number; lon: number }): Area | null {
  const code = countryAt(spot.lat, spot.lon);
  if (!code) return null;
  const area: Area = { country: new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code, group: code === 'AU' ? 'AU' : (groups.get(code) ?? 3) };
  if (code !== 'US' || spot.lon < MAINLAND_WEST || spot.lon > 0) return area;
  let best: { km: number; city: (typeof usCities)[number] } | undefined;
  for (const city of usCities) {
    const km = kilometres(spot, { lat: city[1], lon: city[2] });
    if (km <= US_CITY_REACH_KM && (!best || km < best.km)) best = { km, city };
  }
  return { ...area, us_city: best ? { name: best.city[0], meals: best.city[3], hotel: best.city[4] } : US_STANDARD };
}
