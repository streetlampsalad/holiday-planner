// The spec fixtures, which are the test data (PLAT-4).
import { readFileSync } from 'node:fs';

export const fixtureText = (file: string) => readFileSync(new URL(`../../specs/fixtures/${file}`, import.meta.url), 'utf8');
export const fixture = <T = any>(file: string): T => JSON.parse(fixtureText(file)) as T; // eslint-disable-line @typescript-eslint/no-explicit-any
export const europeV1 = () => {
  const trip = fixture('europe-2026.json');
  trip.options[0].versions.length = 1;
  return trip;
};
