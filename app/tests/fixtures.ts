// The spec fixtures, which are the test data (PLAT-4).
import { readFileSync } from 'node:fs';

export const fixtureText = (file: string) => readFileSync(new URL(`../../specs/fixtures/${file}`, import.meta.url), 'utf8');
export const fixture = <T = any>(file: string): T => JSON.parse(fixtureText(file)) as T; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Europe 2026 with the made-up conditions, holidays and fares of 0011. */
export const europeWhen = () => {
  const trip = fixture('europe-2026.json');
  const when = fixture('europe-2026.when.json');
  const places = Object.entries<{ holiday_years: number[]; months: Record<string, object> }>(when.places);
  trip.conditions = places.flatMap(([place, p]) => Object.entries(p.months).map(([month, c]) => ({ id: `${place}:${month}`, place, month: Number(month), ...c })));
  trip.holidays_checked = places.flatMap(([place, p]) => p.holiday_years.map((year) => ({ id: `${place}:${year}`, place, year, school: 'found' })));
  trip.dates = (when.dated as object[]).map((entry, i) => ({ id: `d${i + 1}`, ...entry }));
  trip.fares = (when.fares as { month: number }[]).map((fare) => ({ id: `m${fare.month}`, ...fare }));
  return trip;
};
export const europeV1 = () => {
  const trip = fixture('europe-2026.json');
  trip.options[0].versions.length = 1;
  return trip;
};
