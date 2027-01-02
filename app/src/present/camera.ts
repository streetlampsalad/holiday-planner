// The camera on the route screen (specs/0009, SHOW-3): the moves between the map of the whole journey
// and the close-ups, as keyframes a browser can play and a recorder can stop anywhere. Chromium 68.
import { fit, type Box } from './map.ts';
import type { Region, Route, View } from './route.ts';

const HEIGHT = 600;
/** How much of the map the corner takes, its margin included. */
const CORNER = 0.37;
/** A close-up goes in this near, in degrees, however close together its places are. */
export const CLOSE_SPAN = 3;
/** Enough keyframes that a zoom keeps the two maps over one another. */
const SAMPLES = 16;

/** Where a close-up's frame lies on the map of the whole journey: how small, and where its middle is. */
export interface Placed {
  scale: number;
  x: number;
  y: number;
}

export function placed(all: Box, region: Box, width: number): Placed {
  const [wide, close] = [fit(all, width), fit(region, width, CLOSE_SPAN)];
  const [west, south] = region;
  const scale = (wide(1, 0)[0] - wide(0, 0)[0]) / (close(1, 0)[0] - close(0, 0)[0]);
  const [wx, wy] = wide(west, south);
  const [cx, cy] = close(west, south);
  return { scale, x: (wx - scale * (cx - width / 2)) / width, y: (wy - scale * (cy - HEIGHT / 2)) / HEIGHT };
}

interface Look {
  opacity: number;
  transform: string;
}
const move = (x: number, y: number, scale: number) => `translate(${(x * 100).toFixed(3)}%, ${(y * 100).toFixed(3)}%) scale(${scale.toFixed(5)})`;
const STILL = move(0, 0, 1);
const between = (n: number) => Math.max(0, Math.min(1, n));

/**
 * One map, `near` of the way from the whole journey (0) to a close-up (1). The close-up starts as
 * small as its place on the wide map, and the wide map grows round it, about the one point they share.
 */
function zoomed(wide: boolean, near: number, at: Placed): Look {
  const size = Math.pow(at.scale, 1 - near);
  const pinned = (middle: number) => ((middle - at.scale / 2) / (1 - at.scale)) * (1 - size);
  const [x, y] = [pinned(at.x), pinned(at.y)];
  if (!wide) return { opacity: between((near - 0.3) / 0.4), transform: move(x, y, size) };
  const grown = size / at.scale;
  return { opacity: near < 1 ? 1 : 0, transform: move(x + size / 2 - grown * at.x, y + size / 2 - grown * at.y, grown) };
}

/** The keyframes of one map over the whole drawing. */
export function camera(route: Route, view: View, at: (region: number) => Placed): Keyframe[] {
  const still = (current: View): Look => ({ opacity: current === view ? 1 : 0, transform: STILL });
  const frames: Keyframe[] = [{ ...still(route.first), offset: 0 }];
  const add = (time: number, look: Look) => frames.push({ ...look, offset: between(time / route.total) });
  let current = route.first;
  for (const { from, to, start, length } of route.moves) {
    add(start, still(current));
    const region = from === null ? to : to === null ? from : null;
    for (let i = 0; i <= SAMPLES; i += 1) {
      const t = i / SAMPLES;
      const eased = t * t * (3 - 2 * t);
      let look: Look;
      // From one close-up straight to another there is no zoom, only a change.
      if (region === null) look = { opacity: view === to ? eased : view === from ? 1 - eased : 0, transform: STILL };
      else if (view === null || view === region) look = zoomed(view === null, to === region ? eased : 1 - eased, at(region));
      else look = { opacity: 0, transform: STILL };
      add(start + length * t, look);
    }
    current = to;
    add(start + length, still(current));
  }
  add(route.total, still(current));
  return frames;
}

/**
 * The route and pins of the map of the whole journey, over the whole drawing. Enlarged many times they
 * would hide the close-up, so they go as a zoom starts and come back as one ends.
 */
export function marks(route: Route): Keyframe[] {
  let shown = route.first === null ? 1 : 0;
  const frames: Keyframe[] = [{ opacity: shown, offset: 0 }];
  const add = (time: number, opacity: number) => frames.push({ opacity, offset: between(time / route.total) });
  for (const { from, to, start, length } of route.moves) {
    if (from !== null && to !== null) continue;
    add(start + (to === null ? length * 0.7 : 0), shown);
    shown = to === null ? 1 : 0;
    add(start + (to === null ? length : length * 0.3), shown);
  }
  add(route.total, shown);
  return frames;
}

/** The first corner of a close-up with none of the route under it, as the class that puts a map there. */
export function freeCorner(region: Region, width: number): string | undefined {
  const project = fit(region.box, width, CLOSE_SPAN);
  const covered = region.covered.map(([lon, lat]) => project(lon, lat));
  const corners = [
    { name: '', right: false, top: false },
    { name: ' hp-story__inset--right', right: true, top: false },
    { name: ' hp-story__inset--top', right: false, top: true },
    { name: ' hp-story__inset--top hp-story__inset--right', right: true, top: true },
  ];
  return corners.filter(({ right, top }) => !covered.some(([x, y]) =>
    (right ? x > width * (1 - CORNER) : x < width * CORNER) && (top ? y < HEIGHT * CORNER : y > HEIGHT * (1 - CORNER))))[0]?.name;
}
