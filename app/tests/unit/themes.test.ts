// The suggested colour set (specs/0017, LOOK-4).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { airportCode } from '../../src/core/airports.ts';
import { suggestColours } from '../../src/core/themes.ts';

const { cases } = JSON.parse(readFileSync(new URL('../../../specs/fixtures/colour-suggestions.json', import.meta.url), 'utf8')) as {
  cases: { name: string; set: string; stops: [number, number, number, number | null][] }[];
};

describe('colour sets', () => {
  test('LOOK-4: every case in the fixture gives its set', () => {
    for (const { name, set, stops } of cases) {
      expect(suggestColours(stops.map(([lat, lon, nights, month]) => ({ lat, lon, nights, month }))), name).toBe(set);
    }
  });
  test('LOOK-1: a city is known however its name is written, and a made-up place has no code', () => {
    expect(airportCode('Los Angeles')).toBe('LAX');
    expect(airportCode('Kraków, Poland')).toBe('KRK');
    expect(airportCode('Nowhereville')).toBeUndefined();
    expect(airportCode('constructor')).toBeUndefined();
  });
});
