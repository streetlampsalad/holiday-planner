// The route map. It draws only what the server's map data says (MAP-1).
import type { Feature, LineString, Point } from 'geojson';
import { AttributionControl, LngLatBounds, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource, type LineLayerSpecification, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import type { LineProps, MapData, PointProps } from '../../core/mapdata.ts';
import type { Selection } from '../components/PlanGrid.tsx';
import { Icon } from '../components/ui.tsx';
import { dashArray, MODE_STYLES } from './config.ts';

setWorkerUrl(workerUrl);

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const pixels = (name: string) => parseFloat(token(name));
export interface Basemap {
  /** "outline" uses only the map bundled with the app. */
  url: string;
}
const outlineStyle = (): StyleSpecification => ({
  version: 8,
  sources: { outline: { type: 'geojson', data: `${location.origin}/data/outline.geojson` } },
  layers: [
    { id: 'water', type: 'background', paint: { 'background-color': token('--color-map-water') } },
    { id: 'land', type: 'fill', source: 'outline', paint: { 'fill-color': token('--color-map-land') } },
    { id: 'borders', type: 'line', source: 'outline', paint: { 'line-color': token('--color-map-boundary'), 'line-width': pixels('--size-border') || 1 } },
  ],
});

const hosted = (url: string) => new URL(url, location.href).hostname.endsWith('openfreemap.org');

type Lines = Feature<LineString, LineProps>[];
type Points = Feature<Point, PointProps>[];
const linesOf = (data: MapData) => data.features.filter((f) => f.geometry.type === 'LineString') as Lines;
const pointsOf = (data: MapData) => data.features.filter((f) => f.geometry.type === 'Point') as Points;

function addRoute(map: MapLibre) {
  if (map.getSource('route')) return;
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const casing = pixels('--line-casing');
  const layout = (cap: string): LineLayerSpecification['layout'] => ({ 'line-cap': cap as 'butt' | 'round', 'line-join': 'round' });
  for (const [mode, style] of Object.entries(MODE_STYLES)) {
    const width = pixels(style.width);
    const normal: LineLayerSpecification['filter'] = ['all', ['==', ['get', 'mode'], mode], ['!', ['in', ['coalesce', ['get', 'status'], ''], ['literal', ['shared', 'only_first']]]]];
    const dash = dashArray(token(style.dash), width);
    map.addLayer({ id: `casing-${mode}`, type: 'line', source: 'route', filter: normal, layout: layout('round'), paint: { 'line-color': token('--color-map-casing'), 'line-width': width + 2 * casing } });
    map.addLayer({ id: `line-${mode}`, type: 'line', source: 'route', filter: normal, layout: layout(token(style.cap)), paint: { 'line-color': token(style.colour), 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) } });
    for (const [status, colour] of [['shared', '--color-map-unchanged'], ['only_first', '--color-map-removed']] as const) {
      map.addLayer({
        id: `${status}-${mode}`, type: 'line', source: 'route', filter: ['all', ['==', ['get', 'mode'], mode], ['==', ['get', 'status'], status]],
        layout: layout(token(style.cap)), paint: { 'line-color': token(colour), 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) },
      });
    }
  }
  map.addLayer({
    id: 'selected', type: 'line', source: 'route', filter: ['==', ['get', 'leg'], -1], layout: layout('round'),
    paint: { 'line-color': token('--color-focus'), 'line-width': pixels('--line-casing'), 'line-gap-width': pixels('--line-train-width') + casing },
  });
}

function element(tag: string, className: string, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}
const icon = (name: string) => element('span', `hp-icon hp-icon--small hp-icon--${name}`);

/** One marker for each place, holding a pin for each visit (MAP-2). */
function pins(points: Points, selected: Selection, onSelect: (s: Selection) => void) {
  const places = new Map<string, Points>();
  for (const point of points) places.set(point.properties.place, [...(places.get(point.properties.place) ?? []), point]);
  return [...places.values()].map((visits) => {
    const numbered = visits.filter((v) => v.properties.number !== null);
    const home = visits.some((v) => v.properties.kind === 'home');
    const shown = numbered.map((v) => element('span', 'hp-pin', String(v.properties.number)));
    if (home) shown.unshift(element('span', 'hp-pin', icon('map-pin')));
    if (!shown.length) shown.push(element('span', 'hp-pin hp-pin--pass'));
    // A place a leg only changes at, such as an airport, is a dot without a label.
    const connection = visits.every((v) => v.properties.stop === null && v.properties.kind === 'pass');
    const node = element('div', 'hp-map-label', ...shown);
    if (!connection) node.append(element('span', 'hp-map-label__name', visits[0].properties.name));
    else node.title = visits[0].properties.name;
    node.dataset.place = visits[0].properties.place;
    node.dataset.kind = home ? 'home' : numbered.length ? 'stop' : 'pass';
    node.dataset.numbers = numbered.map((v) => v.properties.number).join(',');
    const stops = visits.map((v) => v.properties.stop).filter((s): s is number => s !== null);
    node.classList.toggle('is-selected', selected?.kind === 'stop' && stops.includes(selected.n));
    node.addEventListener('click', (e) => {
      if (!stops.length) return;
      e.stopPropagation();
      onSelect({ kind: 'stop', n: stops[stops.length - 1] });
    });
    node.style.zIndex = numbered.length ? '2' : home ? '1' : '0';
    return new Marker({ element: node }).setLngLat(visits[0].geometry.coordinates as [number, number]);
  });
}

const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Puts each place name on the side of its pin where it covers the least. */
function placeNames(container: HTMLElement) {
  const nodes = [...container.querySelectorAll<HTMLElement>('.hp-map-label')];
  // Names also keep off the marker that points home from the edge of the map.
  const taken = [...container.querySelectorAll('.hp-map-label .hp-pin'), ...(container.parentElement?.querySelectorAll('.map__home') ?? [])].map((n) => n.getBoundingClientRect());
  for (const node of nodes) {
    const name = node.querySelector<HTMLElement>('.hp-map-label__name');
    if (!name) continue;
    const covered = ['', 'is-left', 'is-below', 'is-above'].map((side) => {
      name.className = `hp-map-label__name ${side}`;
      const box = name.getBoundingClientRect();
      return { side, count: taken.filter((other) => overlaps(box, other)).length };
    });
    const best = covered.reduce((a, b) => (b.count < a.count ? b : a));
    name.className = `hp-map-label__name ${best.side}`;
    taken.push(name.getBoundingClientRect());
  }
}

/** Where along a line its label may sit: the middle first, then either side of it. */
function spots(c: number[][]) {
  return [0.5, 0.36, 0.64, 0.25, 0.75].map((t) => {
    if (c.length > 2) return c[Math.round((c.length - 1) * t)] as [number, number];
    return [c[0][0] + (c[1][0] - c[0][0]) * t, c[0][1] + (c[1][1] - c[0][1]) * t] as [number, number];
  });
}

/** The mode's icon on each segment, which also selects the leg (MAP-3, MAP-5). */
function labels(lines: Lines, selected: Selection, onSelect: (s: Selection) => void) {
  return lines.filter((l) => l.properties.status !== 'shared').map((line) => {
    const { mode, leg, from, to } = line.properties;
    const style = MODE_STYLES[mode];
    const node = element('button', `hp-leg-label hp-leg-label--icon hp-mode--${mode}`, icon(style.icon));
    node.setAttribute('type', 'button');
    node.setAttribute('aria-label', `${style.name} from ${from} to ${to}`);
    node.title = `${style.name} from ${from} to ${to}`;
    node.setAttribute('aria-pressed', String(selected?.kind === 'leg' && selected.n === leg));
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelect({ kind: 'leg', n: leg });
    });
    const places = spots(line.geometry.coordinates);
    return { marker: new Marker({ element: node }).setLngLat(places[0]), places };
  });
}

/** Moves each leg label clear of pins, names and other labels, and leaves it out where there is no room. */
function placeLabels(container: HTMLElement, legs: ReturnType<typeof labels>) {
  const taken = [...container.querySelectorAll('.hp-map-label .hp-pin, .hp-map-label__name')].map((n) => n.getBoundingClientRect());
  for (const { marker, places } of legs) {
    const node = marker.getElement();
    const free = places.find((at) => {
      marker.setLngLat(at);
      const box = node.getBoundingClientRect();
      return !taken.some((other) => overlaps(box, other));
    });
    // The selected leg is always labelled.
    const shown = free !== undefined || node.getAttribute('aria-pressed') === 'true';
    if (!free) marker.setLngLat(places[0]);
    node.style.visibility = shown ? '' : 'hidden';
    if (shown) taken.push(node.getBoundingClientRect());
  }
}

function boundsOf(coordinates: number[][]) {
  const bounds = new LngLatBounds();
  for (const c of coordinates) bounds.extend(c as [number, number]);
  return bounds;
}

export function RouteMap({ data, basemap, view, selected, onSelect, onPick }: {
  data: MapData;
  basemap: Basemap;
  /** The map is framed afresh when this changes, and otherwise holds still. */
  view: string;
  selected: Selection;
  onSelect(selection: Selection): void;
  /** While set, clicking the map gives a position instead (PLAN-3). */
  onPick?: (lat: number, lon: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const arrangeRef = useRef(() => {});
  const [ready, setReady] = useState(0);
  const [credit, setCredit] = useState<'outline' | 'remote'>('outline');
  const [homeMark, setHomeMark] = useState<{ x: number; y: number; turn: number; name: string } | null>(null);
  const [whole, setWhole] = useState(false);
  const framed = useRef('');
  const latest = useRef({ data, onSelect, onPick });
  latest.current = { data, onSelect, onPick };

  useEffect(() => {
    const map = new MapLibre({ container: container.current!, style: outlineStyle(), center: [20, 30], zoom: 1, attributionControl: false, dragRotate: false, pitchWithRotate: false });
    mapRef.current = map;
    map.on('style.load', () => {
      addRoute(map);
      setReady((n) => n + 1);
    });
    map.on('click', (e) => {
      const { lng, lat } = e.lngLat;
      if (latest.current.onPick) return latest.current.onPick(Number(lat.toFixed(4)), Number(((((lng + 180) % 360) + 360) % 360 - 180).toFixed(4)));
      const hit = map.getSource('route') && map.queryRenderedFeatures(e.point).find((f) => f.source === 'route');
      if (hit) latest.current.onSelect({ kind: 'leg', n: hit.properties.leg as number });
    });
    // The hosted basemap replaces the outline only once it has loaded (MAP-8).
    let gone = false;
    if (basemap.url !== 'outline') {
      void fetch(basemap.url)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('unavailable'))))
        .then((style: StyleSpecification) => {
          if (gone) return;
          map.setStyle(style, { diff: false });
          // OpenFreeMap's credit is written out below; any other basemap shows what it declares.
          if (!hosted(basemap.url)) map.addControl(new AttributionControl({ compact: false }), 'top-right');
          setCredit('remote');
        })
        .catch(() => {});
    }
    return () => {
      gone = true;
      map.remove();
      mapRef.current = null;
    };
  }, [basemap.url]);

  // Lines.
  useEffect(() => {
    const map = mapRef.current!;
    const source = map.getSource('route') as GeoJSONSource | undefined;
    if (!source) return;
    source.setData({ type: 'FeatureCollection', features: linesOf(data) });
    map.setFilter('selected', ['==', ['get', 'leg'], selected?.kind === 'leg' ? selected.n : -1]);
  }, [data, selected, ready]);

  // Pins and labels.
  useEffect(() => {
    const map = mapRef.current!;
    const legs = labels(linesOf(data), selected, (s) => latest.current.onSelect(s));
    const markers = [...legs.map((l) => l.marker), ...pins(pointsOf(data), selected, (s) => latest.current.onSelect(s))];
    for (const marker of markers) marker.addTo(map);
    const arrange = () => {
      // Names first, clear of the pins, then the leg labels around both.
      for (const l of legs) l.marker.getElement().style.visibility = 'hidden';
      placeNames(map.getContainer());
      placeLabels(map.getContainer(), legs);
    };
    arrangeRef.current = arrange;
    map.on('moveend', arrange);
    requestAnimationFrame(arrange);
    return () => {
      map.off('moveend', arrange);
      markers.forEach((m) => m.remove());
    };
  }, [data, selected]);

  const frame = (everything: boolean) => {
    const map = mapRef.current!;
    const home = pointsOf(latest.current.data).find((p) => p.properties.kind === 'home');
    let coordinates = pointsOf(latest.current.data).filter((p) => everything || p !== home).map((p) => p.geometry.coordinates);
    if (everything) coordinates = coordinates.concat(linesOf(latest.current.data).flatMap((l) => l.geometry.coordinates));
    if (!coordinates.length && home) coordinates = [home.geometry.coordinates];
    const pad = pixels('--space-7');
    if (coordinates.length) map.fitBounds(boundsOf(coordinates), { padding: { top: pad * 1.5, bottom: pad, left: pad, right: pad * 2.5 }, maxZoom: 6, animate: false });
  };

  // Frame the destinations when the map opens, not on every edit (MAP-6).
  useEffect(() => {
    const places = pointsOf(data).length;
    if (!places || framed.current === view) return;
    framed.current = view;
    setWhole(false);
    frame(false);
  }, [view, data]);

  // Zoom to what is selected (MAP-5).
  useEffect(() => {
    if (!selected) return;
    const coordinates = selected.kind === 'leg'
      ? linesOf(latest.current.data).filter((l) => l.properties.leg === selected.n).flatMap((l) => l.geometry.coordinates)
      : pointsOf(latest.current.data).filter((p) => p.properties.stop === selected.n).map((p) => p.geometry.coordinates);
    if (coordinates.length) mapRef.current!.fitBounds(boundsOf(coordinates), { padding: pixels('--space-7') * 2, maxZoom: 5.5, duration: 300 });
  }, [selected]);

  // A marker at the edge showing which way home is, while it is out of view.
  useEffect(() => {
    const map = mapRef.current!;
    const update = () => {
      const home = pointsOf(latest.current.data).find((p) => p.properties.kind === 'home');
      if (!home) return setHomeMark(null);
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      const at = map.project(home.geometry.coordinates as [number, number]);
      if (at.x >= 0 && at.x <= w && at.y >= 0 && at.y <= h) return setHomeMark(null);
      const [dx, dy] = [at.x - w / 2, at.y - h / 2];
      const inset = pixels('--space-7');
      const scale = Math.min((w / 2 - inset * 1.5) / Math.abs(dx || 1), (h / 2 - inset) / Math.abs(dy || 1));
      setHomeMark({ x: w / 2 + dx * scale, y: h / 2 + dy * scale, turn: (Math.atan2(dy, dx) * 180) / Math.PI, name: home.properties.name });
    };
    map.on('move', update);
    map.on('resize', update);
    update();
    return () => { map.off('move', update); map.off('resize', update); };
  }, [data, ready]);

  // The marker is drawn after the map has stopped, so names are placed again when it comes or goes.
  const homeShown = homeMark !== null;
  useEffect(() => { arrangeRef.current(); }, [homeShown]);

  const modes = [...new Set(linesOf(data).map((l) => l.properties.mode))];
  return (
    <>
      <div className="map" ref={container} data-testid="map" style={{ position: 'absolute' }} />
      <div className="map__controls">
        <button type="button" className="hp-button hp-button--compact" onClick={() => { frame(!whole); setWhole(!whole); }}>
          {whole ? 'Destinations' : 'Whole journey'}
        </button>
      </div>
      {homeMark && (
        <span className="hp-badge map__home" data-testid="home-direction" style={{ left: homeMark.x, top: homeMark.y }}>
          <span style={{ '--turn': `${homeMark.turn}deg`, display: 'inline-flex' } as React.CSSProperties}><Icon name="arrow-right" /></span>
          {homeMark.name}
        </span>
      )}
      {modes.length > 0 && (
        <ul className="hp-legend hp-legend--row map__legend" aria-label="Legend">
          {modes.map((mode) => (
            <li key={mode} className={`hp-mode--${mode}`}>
              <svg className="hp-swatch" viewBox="0 0 32 16" aria-hidden="true"><path className="hp-line" d="M2 8H30" /></svg>
              <Icon name={MODE_STYLES[mode].icon} />{MODE_STYLES[mode].name}
            </li>
          ))}
        </ul>
      )}
      <div className="map__credit" data-testid="map-credit">
        {credit === 'outline' ? 'Map outline: Natural Earth'
          : hosted(basemap.url) ? 'OpenFreeMap © OpenMapTiles, data from OpenStreetMap'
          : `Basemap from ${new URL(basemap.url, location.href).hostname}`}
      </div>
    </>
  );
}
