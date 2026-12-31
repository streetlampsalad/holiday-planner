/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from 'vitest';
import { compareMapData, mapData } from '../../src/core/mapdata.ts';
import { fixture } from '../fixtures.ts';

const europe = fixture('europe-2026.json');
const us = fixture('us-canada.json');
const [v1, v2] = europe.options[0].versions;
const lines = (data: any) => data.features.filter((f: any) => f.geometry.type === 'LineString');
const points = (data: any) => data.features.filter((f: any) => f.geometry.type === 'Point');

test('MAP-1: every segment is a line with its mode, leg number and whether it is approximate', () => {
  const expected = v2.legs.flatMap((leg: any, i: number) => leg.segments.map((s: any) => [i + 1, s.mode, s.mode === 'train']));
  expect(lines(mapData(europe, v2)).map((f: any) => [f.properties.leg, f.properties.mode, f.properties.approximate])).toEqual(expected);
});

test('MAP-2: stops with nights are numbered in order; home and pass-through places are not', () => {
  const all = points(mapData(europe, v2));
  const numbered = all.filter((f: any) => f.properties.number !== null);
  expect(numbered.map((f: any) => [f.properties.number, f.properties.name])).toEqual(
    ['Krakow', 'Salzburg', 'Cinque Terre', 'Florence', 'Athens', 'Rhodes', 'Amsterdam'].map((name, i) => [i + 1, name]),
  );
  expect(all.filter((f: any) => f.properties.kind === 'home').map((f: any) => f.properties.name)).toEqual(['Melbourne']);
  expect(all.filter((f: any) => f.properties.kind === 'pass').map((f: any) => f.properties.name)).toEqual(['Amsterdam', 'Pisa Airport']);
});

test('MAP-4: flights and boats are curves, ground travel is straight and approximate', () => {
  for (const line of lines(mapData(europe, v2))) {
    const { mode, approximate } = line.properties;
    expect(approximate).toBe(mode !== 'flight' && mode !== 'boat');
    expect(line.geometry.coordinates.length > 2).toBe(mode === 'flight' || mode === 'boat');
  }
});

test('MAP-4: lines cross the date line the short way', () => {
  const data = mapData(us, us.options[0].versions[0]);
  expect(lines(data).length).toBeGreaterThan(0);
  for (const line of lines(data)) {
    const coords = line.geometry.coordinates;
    for (let i = 1; i < coords.length; i += 1) expect(Math.abs(coords[i][0] - coords[i - 1][0])).toBeLessThanOrEqual(180);
  }
});

test('MAP-7: comparing versions 1 and 2 marks 3 legs only in each and 6 shared', () => {
  const data = compareMapData(europe, v1, v2);
  expect(data.legs).toEqual({ only_first: 3, only_second: 3, shared: 6 });
  const marked = (side: any, status: string) => new Set(lines(side).filter((f: any) => f.properties.status === status).map((f: any) => f.properties.leg)).size;
  expect(marked(data.first, 'only_first')).toBe(3);
  expect(marked(data.second, 'only_second')).toBe(3);
});
