// Searching the bundled place list (PLAN-3). No internet needed.
import { existsSync, readFileSync } from 'node:fs';

export interface FoundPlace {
  name: string;
  country: string;
  lat: number;
  lon: number;
}
type Row = [string, string, number, number, number?];

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/gi, 'l').replace(/ø/gi, 'o').toLowerCase().trim();
let index: { key: string; row: Row; rank: number }[] | undefined;
let cityRows: Row[] | undefined;

function loadCities() {
  const file = new URL('../../dist/data/places.json', import.meta.url);
  if (!existsSync(file)) throw new Error('The place list is missing: run "npm run build"');
  return (cityRows ??= JSON.parse(readFileSync(file, 'utf8')) as Row[]);
}

/** The country of the nearest town, or null in the middle of nowhere. */
export function countryAt(lat: number, lon: number): string | null {
  let best = 25; // 5 degrees, squared
  let country: string | null = null;
  const narrow = Math.cos((lat * Math.PI) / 180);
  for (const row of loadCities()) {
    const across = Math.abs(row[3] - lon) % 360;
    const away = (row[2] - lat) ** 2 + (Math.min(across, 360 - across) * narrow) ** 2;
    if (away < best) {
      best = away;
      country = row[1];
    }
  }
  return country;
}

function load() {
  if (index) return index;
  const cities = loadCities();
  const regions = JSON.parse(readFileSync(new URL('./regions.json', import.meta.url), 'utf8')) as Row[];
  index = [
    ...regions.map((row) => ({ key: fold(row[0]), row, rank: Number.MAX_SAFE_INTEGER })),
    ...cities.map((row) => ({ key: fold(row[0]), row, rank: row[4] ?? 0 })),
  ];
  return index;
}

/** The country of the nearest town within about a degree, for a place with none set (WHEN-6). */
export function nearestCountry(lat: number, lon: number): string | undefined {
  let best: { country: string; distance: number } | undefined;
  for (const { row, rank } of load()) {
    // Regions cover too much ground to say which side of a border a point is.
    if (rank === Number.MAX_SAFE_INTEGER) continue;
    const distance = (row[2] - lat) ** 2 + ((row[3] - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (distance < 1 && (!best || distance < best.distance)) best = { country: row[1], distance };
  }
  return best?.country;
}

export function searchPlaces(query: string, limit = 8): FoundPlace[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const found = load()
    .filter((e) => e.key.startsWith(q) || e.key.includes(` ${q}`))
    .sort((a, b) => Number(b.key === q) - Number(a.key === q) || b.rank - a.rank);
  const seen = new Set<string>();
  const results: FoundPlace[] = [];
  for (const { row } of found) {
    const id = `${fold(row[0])}|${row[1]}|${Math.round(row[2])}|${Math.round(row[3])}`;
    if (seen.has(id)) continue;
    seen.add(id);
    results.push({ name: row[0], country: names.of(row[1]) ?? row[1], lat: row[2], lon: row[3] });
    if (results.length === limit) break;
  }
  return results;
}
