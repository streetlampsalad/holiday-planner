// How the route screen draws itself (specs/0009, SHOW-3): what is drawn when, and on which map. No
// page is needed to work it out, so the phone knows how long it lasts and the tests can read it.
import type { Position } from 'geojson';
import { nearLon, type LineProps, type PointProps } from '../core/mapdata.ts';
import type { Story } from '../server/story.ts';
import { boundsOf, type Box } from './map.ts';
import { ENTERING_MS } from './steps.ts';

/** A part of a journey longer than this is a long haul. */
export const LONG_HAUL_KM = 3000;
/** The whole drawing lasts no longer than this. */
export const ROUTE_MOST_MS = 15_000;
const LONG_MS = 1200;
const SHORT_MS = 800;
const CAMERA_MS = 1100;
/** A close-up with nothing to draw on it, such as one stop on an island, is still looked at. */
const HOLD_MS = 800;

export interface Region {
  /** What its close-up frames: its places and the parts between them. */
  box: Box;
  /** Where its places and the parts between them are, which the corner map must not cover. */
  covered: Position[];
  nights: number;
  /** The place the map of the whole journey names for it. */
  names: string;
}

/** A region's close-up, or with null the map of the whole journey. */
export type View = number | null;

export interface Route {
  regions: Region[];
  /** Each part of the journey: when it is drawn, and for how long. */
  draws: { leg: number; segment: number; start: number; length: number }[];
  /** Each change of map, in order. */
  moves: { from: View; to: View; start: number; length: number }[];
  /** The map the drawing starts on, and the one it ends on. */
  first: View;
  rest: View;
  total: number;
}

const RAD = Math.PI / 180;
export function kilometres([aLon, aLat]: Position, [bLon, bLat]: Position): number {
  const half = Math.sin(((bLat - aLat) * RAD) / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(((bLon - aLon) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(half)));
}

/** One list of many. The TV's browser has no flatMap. */
const joined = <T>(lists: T[][]): T[] => ([] as T[]).concat(...lists);

/** Points along a path, close enough together that none of it is missed. */
const along = (path: Position[]): Position[] => joined(path.map((a, i) => {
  const b = path[i + 1] ?? a;
  return Array.from({ length: 16 }, (_, k): Position => [a[0] + ((b[0] - a[0]) * k) / 16, a[1] + ((b[1] - a[1]) * k) / 16]);
}));

/** One place, however many turns of the globe its longitude has run through. */
const key = ([lon, lat]: Position) => `${nearLon(lon, 0).toFixed(3)} ${lat.toFixed(3)}`;

export function routeOf({ map, screens }: Pick<Story, 'map' | 'screens'>): Route {
  const lines = joined(map.features.map((f) => {
    if (f.geometry.type !== 'LineString') return [];
    const path = f.geometry.coordinates;
    const ends = [path[0], path[path.length - 1]];
    return [{ ...(f.properties as LineProps), path, ends: ends.map(key), long: kilometres(ends[0], ends[1]) > LONG_HAUL_KM }];
  }));
  const points = joined(map.features.map((f) => (f.geometry.type === 'Point' ? [{ ...(f.properties as PointProps), at: f.geometry.coordinates }] : [])));
  const nights = new Map(joined(screens.map((s): [number, number][] => (s.screen === 'stop' ? [[s.number, s.nights]] : []))));

  // Places joined by parts that are not long hauls are one region.
  const parents = new Map<string, string>();
  const root = (id: string): string => {
    const parent = parents.get(id);
    if (parent === undefined || parent === id) return id;
    const found = root(parent);
    parents.set(id, found);
    return found;
  };
  for (const line of lines) if (!line.long) parents.set(root(line.ends[0]), root(line.ends[1]));

  // With no long haul the whole journey is read on one map. Otherwise each region where a night is
  // spent has a close-up.
  const regions: Region[] = [];
  const regionAt = new Map<string, number>();
  if (lines.some((l) => l.long)) {
    for (const point of points) {
      const id = root(key(point.at));
      if (point.kind !== 'stop' || regionAt.has(id)) continue;
      const here = points.filter((p) => root(key(p.at)) === id);
      const stops = here.filter((p) => p.kind === 'stop');
      const stayed = (p: { number: number | null }) => nights.get(p.number!) ?? 0;
      const positions = here.map((p) => p.at);
      const paths = lines.filter((l) => !l.long && root(l.ends[0]) === id).map((l) => l.path);
      regionAt.set(id, regions.length);
      regions.push({
        box: boundsOf(positions.concat(joined(paths))),
        covered: positions.concat(joined(paths.map(along))),
        nights: stops.reduce((sum, p) => sum + stayed(p), 0),
        names: stops.reduce((most, p) => (stayed(p) > stayed(most) ? p : most)).place,
      });
    }
  }
  const regionOf = (end: string): View => regionAt.get(root(end)) ?? null;
  const viewOf = (line: (typeof lines)[number]): View => (line.long ? null : regionOf(line.ends[0]));

  const draws: Route['draws'] = [];
  const moves: Route['moves'] = [];
  let time = ENTERING_MS;
  let view: View | undefined;
  let first: View = null;
  const look = (to: View) => {
    if (view === undefined) first = to;
    else if (view !== to) {
      moves.push({ from: view, to, start: time, length: CAMERA_MS });
      time += CAMERA_MS;
    }
    view = to;
  };
  lines.forEach((line, i) => {
    look(viewOf(line));
    const length = line.long ? LONG_MS : SHORT_MS;
    draws.push({ leg: line.leg, segment: line.segment, start: time, length });
    time += length;
    // A long haul to a region whose close-up no part of the journey would bring up.
    const arrived = line.long ? regionOf(line.ends[1]) : null;
    const next = lines[i + 1];
    if (arrived !== null && (!next || viewOf(next) !== arrived)) {
      look(arrived);
      time += HOLD_MS;
    }
  });
  const rest: View = regions.length ? regions.reduce((most, r, i) => (r.nights > regions[most].nights ? i : most), 0) : null;
  look(rest);

  // A long journey is drawn faster, so as not to go past the most the screen may take.
  const quicker = Math.min(1, ROUTE_MOST_MS / time);
  for (const part of [...draws, ...moves]) {
    part.start *= quicker;
    part.length *= quicker;
  }
  return { regions, draws, moves, first, rest, total: Math.round(time * quicker) };
}
