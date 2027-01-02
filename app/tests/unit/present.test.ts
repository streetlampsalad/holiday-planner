import { expect, test } from 'vitest';
import { mapData } from '../../src/core/mapdata.ts';
import { linePath } from '../../src/present/map.ts';
import { routeOf, ROUTE_MOST_MS } from '../../src/present/route.ts';

test('SHOW-3: a line is cut where it leaves the picture, and picks up again where it returns', () => {
  expect(linePath([[10, 10], [50, 10]], 100, 0)).toBe('M10.0 10.0L50.0 10.0');
  expect(linePath([[50, 10], [100_000, 10]], 100, 0)).toBe('M50.0 10.0L100.0 10.0');
  expect(linePath([[50, 10], [150, 10], [150, 20], [50, 20]], 100, 0)).toBe('M50.0 10.0L100.0 10.0M100.0 20.0L50.0 20.0');
  expect(linePath([[-500, -500], [-400, 900]], 100, 0)).toBe('');
});

/** A made-up trip from Melbourne through these stops and home again. */
function journey(stops: [string, number, number, number][]) {
  const places = [['Melbourne', -37.81, 144.96], ...stops].map(([name, lat, lon]) => ({ id: name as string, name: name as string, lat: lat as number, lon: lon as number }));
  const ids = ['Melbourne', ...stops.map((s) => s[0]), 'Melbourne'];
  const plan = {
    stops: stops.map(([place, , , nights]) => ({ place, nights })),
    legs: ids.slice(1).map((to, i) => ({ segments: [{ mode: 'train', from: ids[i], to }] })),
  };
  const screens = stops.map(([, , , nights], i) => ({ screen: 'stop', number: i + 1, nights }));
  return routeOf({ map: mapData({ home: 'Melbourne', places }, plan as never), screens: screens as never });
}
const JAPAN: [string, number, number, number][] = [['Tokyo', 35.68, 139.69, 4], ['Kyoto', 35.01, 135.77, 3], ['Osaka', 34.69, 135.5, 2]];
const HAWAII: [string, number, number, number] = ['Honolulu', 21.31, -157.86, 5];

test('SHOW-3: long hauls are drawn on the whole journey, the rest close up, and it ends close up', () => {
  const route = journey(JAPAN);
  expect(route.regions).toHaveLength(1);
  expect([route.first, route.rest]).toEqual([null, 0]);
  expect(route.moves.map((m) => [m.from, m.to])).toEqual([[null, 0], [0, null], [null, 0]]);
  expect(route.draws).toHaveLength(4);
  const [out, there] = route.moves;
  const [flight, first, second, home] = route.draws;
  expect(flight.start + flight.length).toBeLessThanOrEqual(out.start);
  expect(first.start).toBeGreaterThanOrEqual(out.start + out.length);
  expect(second.start + second.length).toBeLessThanOrEqual(there.start);
  expect(home.start).toBeGreaterThanOrEqual(there.start + there.length);
  expect(route.total).toBeLessThanOrEqual(ROUTE_MOST_MS);
});

test('SHOW-3: two regions far apart each get a close-up, in travel order', () => {
  const route = journey([...JAPAN, HAWAII]);
  expect(route.regions.map((r) => r.nights)).toEqual([9, 5]);
  expect(route.moves.map((m) => m.to)).toEqual([0, null, 1, null, 0]);
  expect(route.rest).toBe(0);
});

test('SHOW-3: a journey with no long haul is drawn on one map', () => {
  const route = journey([['Sydney', -33.87, 151.21, 3], ['Brisbane', -27.47, 153.03, 4]]);
  expect([route.regions, route.moves, route.first, route.rest]).toEqual([[], [], null, null]);
  expect(route.draws).toHaveLength(3);
});

test('SHOW-3: a long journey is drawn faster, never for longer than 15 seconds', () => {
  const many = Array.from({ length: 30 }, (_, i): [string, number, number, number] => [`Town ${i}`, 34 + i / 10, 133 + i / 5, 1]);
  const route = journey(many);
  expect(route.total).toBe(ROUTE_MOST_MS);
  for (const part of [...route.draws, ...route.moves]) expect(part.start + part.length).toBeLessThanOrEqual(ROUTE_MOST_MS);
});
