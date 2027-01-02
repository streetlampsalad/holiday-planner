// The route map on a story screen: plain SVG, so a TV's old browser can draw it, with the lines of
// the design system (MAP-3). It draws the map data it is given and the outline the app ships with.
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { nearLon, type LineProps, type MapData, type PointProps } from '../core/mapdata.ts';

export type Outline = FeatureCollection<Geometry>;
export type Box = [west: number, south: number, east: number, north: number];

const HEIGHT = 600;
const RAD = Math.PI / 180;
const x = (lon: number) => lon * RAD;
const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-80, Math.min(80, lat)) * RAD) / 2));

export function boundsOf(positions: Position[]): Box {
  return positions.reduce<Box>(
    ([w, s, e, n], [lon, lat]) => [Math.min(w, lon), Math.min(s, lat), Math.max(e, lon), Math.max(n, lat)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

/** A projection that fits the box, with room round it, into a picture `width` by 600. */
export function fit(box: Box, width: number, minSpan = 6) {
  const [west, south, east, north] = box;
  const [cx, cy] = [(x(west) + x(east)) / 2, (y(south) + y(north)) / 2];
  const spanX = Math.max(x(east) - x(west), minSpan * RAD) * 1.3;
  const spanY = Math.max(y(north) - y(south), minSpan * RAD) * 1.3;
  const scale = Math.min(width / spanX, HEIGHT / spanY);
  return (lon: number, lat: number): [number, number] => [width / 2 + (x(lon) - cx) * scale, HEIGHT / 2 - (y(lat) - cy) * scale];
}

/**
 * The path of a line with what is far outside the picture cut away. Zoomed in, a flight from home runs
 * for tens of thousands of units, and a dashed line that long is very slow to draw.
 */
export function linePath(points: [number, number][], width: number, margin = 20): string {
  const [left, top, right, bottom] = [-margin, -margin, width + margin, HEIGHT + margin];
  let d = '';
  let drawnTo = '';
  for (let i = 1; i < points.length; i += 1) {
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    const [dx, dy] = [x1 - x0, y1 - y0];
    // The part of the step, from 0 to 1, that is inside all four edges.
    let [from, to] = [0, 1];
    const inside = [[-dx, x0 - left], [dx, right - x0], [-dy, y0 - top], [dy, bottom - y0]].every(([towards, room]) => {
      if (towards === 0) return room >= 0;
      const meets = room / towards;
      if (towards < 0) from = Math.max(from, meets);
      else to = Math.min(to, meets);
      return from <= to;
    });
    if (!inside) continue;
    const at = (t: number) => `${(x0 + t * dx).toFixed(1)} ${(y0 + t * dy).toFixed(1)}`;
    if (at(from) !== drawnTo) d += `M${at(from)}`;
    drawnTo = at(to);
    d += `L${drawnTo}`;
  }
  return d;
}

export function svg(name: string, attributes: Record<string, string | number> = {}, text?: string): SVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const key of Object.keys(attributes)) element.setAttribute(key, String(attributes[key]));
  if (text !== undefined) element.textContent = text;
  return element;
}

const rings = (geometry: Geometry): Position[][] =>
  geometry.type === 'Polygon' ? geometry.coordinates
    : geometry.type === 'MultiPolygon' ? geometry.coordinates.reduce<Position[][]>((all, polygon) => all.concat(polygon), [])
      : [];

/** Land drawn before, so that stepping along a route does not work it out again. */
const drawnLand = new WeakMap<Outline, Map<string, string>>();

function land(outline: Outline, project: ReturnType<typeof fit>, width: number) {
  const key = `${width}|${project(0, 0).join()}|${project(10, 10).join()}`;
  const known = drawnLand.get(outline) ?? new Map<string, string>();
  drawnLand.set(outline, known);
  let d = known.get(key);
  if (d === undefined) {
    d = landPath(outline, project, width);
    known.set(key, d);
  }
  return svg('path', { d, class: 'hp-story__land' });
}

function landPath(outline: Outline, project: ReturnType<typeof fit>, width: number) {
  let d = '';
  for (const feature of outline.features) {
    for (const points of rings(feature.geometry)) {
      // A shape over the date line is kept in one piece, or its edge would cross the whole map.
      let previous = points[0][0];
      const ring = points.map(([lon, lat]) => [(previous = nearLon(lon, previous)), lat]);
      const [west, south, east, north] = boundsOf(ring);
      // A route may run past the date line, so the land is also tried one turn either side.
      for (const turn of [-360, 0, 360]) {
        const [left, bottom] = project(west + turn, south);
        const [right, top] = project(east + turn, north);
        // Off the picture, or too small to see.
        if (right < 0 || left > width || bottom < 0 || top > HEIGHT || (right - left < 2 && bottom - top < 2)) continue;
        // Points that would fall on top of each other are left out, which a TV is grateful for.
        let [lastX, lastY] = [Infinity, Infinity];
        const kept: string[] = [];
        for (const [lon, lat] of ring) {
          const [px, py] = project(lon + turn, lat);
          if (Math.abs(px - lastX) + Math.abs(py - lastY) < 1.5) continue;
          [lastX, lastY] = [px, py];
          kept.push(`${px.toFixed(1)} ${py.toFixed(1)}`);
        }
        d += `M${kept.join('L')}Z`;
      }
    }
  }
  return d;
}

export interface MapChoices {
  data: MapData;
  outline: Outline;
  width: number;
  box: Box;
  minSpan?: number;
  /** How to draw each leg: left out when this returns null. */
  leg(number: number): 'mode' | 'faint' | null;
  /** Names and stop numbers. Left out of a map too small to read them. */
  labels?: boolean;
  /** The height of that writing, in the picture's own units. */
  text?: number;
  /** Only these places are named and numbered, and none over another. */
  named?: Set<string>;
}

export function drawMap({ data, outline, width, box, minSpan, leg, labels = true, text = 20, named: only }: MapChoices): SVGElement {
  const project = fit(box, width, minSpan);
  const root = svg('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, class: 'hp-story__map', preserveAspectRatio: 'xMidYMid slice', role: 'img', 'aria-label': 'Map of the route' });
  root.appendChild(land(outline, project, width));
  // The route and its places, apart from the land, so that a camera can leave them out for a moment.
  const marks = svg('g', { class: 'hp-story__marks' });
  root.appendChild(marks);
  for (const feature of data.features) {
    if (feature.geometry.type !== 'LineString') continue;
    const props = feature.properties as LineProps;
    const style = leg(props.leg);
    if (!style) continue;
    const d = linePath(feature.geometry.coordinates.map(([lon, lat]) => project(lon, lat)), width);
    const group = svg('g', { class: `hp-mode--${props.mode}`, 'data-leg': props.leg, 'data-segment': props.segment });
    if (style === 'mode') group.appendChild(svg('path', { d, class: 'hp-line-casing' }));
    group.appendChild(svg('path', { d, class: style === 'mode' ? 'hp-line' : 'hp-line hp-line--unchanged' }));
    marks.appendChild(group);
  }

  const taken: Box[] = [];
  const clear = (b: Box) => taken.every(([w, s, e, n]) => b[2] < w || b[0] > e || b[3] < s || b[1] > n);
  const points = data.features.filter((f) => f.geometry.type === 'Point');
  // Pins and the space round names grow with the writing.
  const grown = text / 20;
  for (const feature of points) {
    const props = feature.properties as PointProps;
    const [px, py] = project(...(feature.geometry.coordinates as [number, number]));
    // A place the map does not name has a small pin, so that those close together stay apart.
    const radius = (props.kind === 'stop' && (!only || only.has(props.place)) ? 14 : props.kind === 'pass' ? 5 : 9) * (labels ? grown : 1);
    marks.appendChild(svg('circle', { cx: px, cy: py, r: radius, class: props.kind === 'pass' ? 'hp-story__dot hp-story__dot--pass' : 'hp-story__dot' }));
    if (labels && props.number !== null && (!only || only.has(props.place))) marks.appendChild(svg('text', { x: px, y: py, class: 'hp-story__number', 'font-size': text }, String(props.number)));
    taken.push([px - radius, py - radius, px + radius, py + radius]);
  }
  if (!labels) return root;
  const named = new Set<string>();
  // The places this map is about get their names first.
  const about = ({ geometry }: (typeof points)[number]) => {
    const [lon, lat] = geometry.coordinates as [number, number];
    return lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3] ? 0 : 1;
  };
  for (const feature of points.slice().sort((a, b) => about(a) - about(b))) {
    const props = feature.properties as PointProps;
    if (named.has(props.place) || (only ? !only.has(props.place) : props.kind === 'pass')) continue;
    named.add(props.place);
    const [px, py] = project(...(feature.geometry.coordinates as [number, number]));
    const [w, h] = [props.name.length * 11 * grown, 22 * grown];
    const [beside, below] = [20 * grown, 18 * grown];
    // Right of the pin, or wherever else there is room.
    const places: [number, number][] = [[px + beside, py - h / 2], [px - beside - w, py - h / 2], [px - w / 2, py + below], [px - w / 2, py - below - h]];
    const free = places.find(([a, b]) => a >= 0 && a + w <= width && b >= 0 && b + h <= HEIGHT && clear([a, b, a + w, b + h]));
    // With no room, a name the map is not about is left out rather than written over another.
    if (!free && (only || about(feature))) continue;
    const [lx, ly] = free ?? places[0];
    taken.push([lx, ly, lx + w, ly + h]);
    marks.appendChild(svg('text', { x: lx, y: ly + h * 0.8, class: 'hp-story__label', 'font-size': text }, props.name));
  }
  return root;
}
