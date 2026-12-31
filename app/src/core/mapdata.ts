// The data the map draws (MAP-1 to MAP-4, MAP-7). The screen draws only this.
import type { Feature, FeatureCollection, LineString, Point, Position } from 'geojson';
import { chain, pairKey } from './chain.ts';
import type { Mode, Place, Plan, Trip } from './types.ts';

export type Status = 'shared' | 'only_first' | 'only_second';
export interface PointProps {
  kind: 'home' | 'stop' | 'pass';
  place: string;
  name: string;
  /** Visiting-order number, for stops with a night or more. */
  number: number | null;
  stop: number | null;
}
export interface LineProps {
  mode: Mode;
  leg: number;
  segment: number;
  from: string;
  to: string;
  approximate: boolean;
  status?: Status;
}
export type MapData = FeatureCollection<Point | LineString, PointProps | LineProps>;

const RAD = Math.PI / 180;
/** The same longitude, moved by whole turns to within half a turn of `near`. */
export const nearLon = (lon: number, near: number) => lon - 360 * Math.round((lon - near) / 360);

function greatCircle(a: Position, b: Position, steps = 64): Position[] {
  const vector = ([lon, lat]: Position) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const [u, v] = [vector(a), vector(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
  if (angle < 1e-6) return [a, b];
  const points: Position[] = [];
  let lon = a[0];
  for (let i = 0; i <= steps; i += 1) {
    const [s, t] = [Math.sin((1 - i / steps) * angle) / Math.sin(angle), Math.sin((i / steps) * angle) / Math.sin(angle)];
    const [x, y, z] = [0, 1, 2].map((k) => s * u[k] + t * v[k]);
    lon = nearLon(Math.atan2(y, x) / RAD, lon);
    points.push([lon, Math.atan2(z, Math.hypot(x, y)) / RAD]);
  }
  return points;
}

/** A gentle bow to one side, so a crossing by sea reads differently from a road. */
function bow(a: Position, b: Position, steps = 32): Position[] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const control = [(a[0] + b[0]) / 2 - dy * 0.2, (a[1] + b[1]) / 2 + dx * 0.2];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [0, 1].map((k) => (1 - t) ** 2 * a[k] + 2 * (1 - t) * t * control[k] + t ** 2 * b[k]);
  });
}

export function path(mode: Mode, from: Place, to: Place, startLon = from.lon): Position[] {
  const a = [startLon, from.lat];
  const b = [nearLon(to.lon, startLon), to.lat];
  if (mode === 'flight') return greatCircle(a, b);
  if (mode === 'boat') return bow(a, b);
  return [a, b];
}

export function mapData(trip: Pick<Trip, 'home' | 'places'>, plan: Plan): MapData {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const lines: Feature<LineString, LineProps>[] = [];
  // Longitudes run on continuously along the route, so it never wraps the wrong way (MAP-4).
  const lons = new Map<string, number>();
  let lon = (trip.home && places.get(trip.home)?.lon) || places.get(plan.stops[0]?.place)?.lon || 0;
  if (trip.home) lons.set(trip.home, lon);
  const visit = (id: string) => {
    const place = places.get(id);
    if (!place) return;
    lon = nearLon(place.lon, lon);
    if (!lons.has(id)) lons.set(id, lon);
  };

  const pairs = chain(trip.home, plan);
  plan.legs.forEach((leg, i) => {
    leg.segments.forEach((segment, s) => {
      const [from, to] = [places.get(segment.from), places.get(segment.to)];
      if (!from || !to) return;
      const coordinates = path(segment.mode, from, to, nearLon(from.lon, lon));
      lon = coordinates[coordinates.length - 1][0];
      if (!lons.has(to.id)) lons.set(to.id, lon);
      lines.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: { mode: segment.mode, leg: i + 1, segment: s + 1, from: from.name, to: to.name, approximate: segment.mode !== 'flight' && segment.mode !== 'boat' },
      });
    });
    if (leg.segments.length === 0) visit(pairs[i][1]);
  });

  const point = (place: Place, kind: PointProps['kind'], number: number | null, stop: number | null): Feature<Point, PointProps> => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lons.get(place.id) ?? place.lon, place.lat] },
    properties: { kind, place: place.id, name: place.name, number, stop },
  });
  const points: Feature<Point, PointProps>[] = [];
  const home = trip.home ? places.get(trip.home) : undefined;
  if (home) points.push(point(home, 'home', null, null));
  let number = 0;
  plan.stops.forEach((stop, i) => {
    const place = places.get(stop.place);
    if (place) points.push(point(place, stop.nights ? 'stop' : 'pass', stop.nights ? (number += 1) : null, i + 1));
  });
  // Places a leg only connects through, such as an airport.
  const stops = new Set([trip.home, ...plan.stops.map((s) => s.place)]);
  for (const id of new Set(plan.legs.flatMap((l) => l.segments.map((s) => s.to)))) {
    const place = places.get(id);
    if (place && !stops.has(id)) points.push(point(place, 'pass', null, null));
  }
  return { type: 'FeatureCollection', features: [...points, ...lines] };
}

/** Both plans' routes, each leg marked as shared or in one only (MAP-7). */
export function compareMapData(trip: Pick<Trip, 'home' | 'places'>, first: Plan, second: Plan) {
  const spare = chain(trip.home, second).map(pairKey);
  const onlyFirst = new Set<number>();
  const sharedSecond = new Set<number>();
  chain(trip.home, first).forEach((pair, i) => {
    const j = spare.indexOf(pairKey(pair));
    if (j < 0) onlyFirst.add(i + 1);
    else {
      spare[j] = '';
      sharedSecond.add(j + 1);
    }
  });
  const onlySecond = chain(trip.home, second).map((_, i) => i + 1).filter((n) => !sharedSecond.has(n));
  const mark = (data: MapData, status: (leg: number) => Status): MapData => ({
    ...data,
    features: data.features.map((f) => (f.geometry.type === 'LineString' ? { ...f, properties: { ...f.properties, status: status((f.properties as LineProps).leg) } } : f)),
  });
  return {
    first: mark(mapData(trip, first), (leg) => (onlyFirst.has(leg) ? 'only_first' : 'shared')),
    second: mark(mapData(trip, second), (leg) => (sharedSecond.has(leg) ? 'shared' : 'only_second')),
    legs: { shared: sharedSecond.size, only_first: onlyFirst.size, only_second: onlySecond.length },
  };
}
