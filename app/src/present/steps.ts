// Where a presentation is and where next and back lead. The presentation and the phone remote share it.
import type { Screen, StopScreen, Story } from '../server/story.ts';

/** The longest any movement lasts. Next during one goes to its end (SHOW-19). */
export const MOVING_MS = 1200;

export interface At {
  screen: number;
  /** Steps taken on this screen after its title: legs drawn on the route, parts shown of a stop. */
  step: number;
}

export function legsOf(story: Story): number {
  const route = story.screens.filter((s) => s.screen === 'route')[0];
  return story.map.features.length && route && route.screen === 'route' ? route.legs.length : 0;
}

export interface Picture {
  place: string;
  activity?: string;
  highlight?: true;
}

/** The photos of a stop's collage: the place's, then each activity's, highlights first (SHOW-24). */
export function picturesOf(story: Story, screen: StopScreen): Picture[] {
  const here = story.stops[screen.number - 1];
  const place: Picture[] = here.photo ? [{ place: here.place }] : [];
  return place.concat((screen.activities ?? []).filter((a) => a.photo).map((a) => ({ place: here.place, activity: a.name, ...(a.highlight ? { highlight: true as const } : {}) })));
}

/** How many presses of next a screen takes before the following one (SHOW-19). */
export function stepsOf(story: Story, screen: Screen): number {
  if (screen.screen === 'route') return legsOf(story);
  // How you get there, then the collage where there are photos.
  return screen.screen === 'stop' ? (picturesOf(story, screen).length ? 2 : 1) : 0;
}

/** One press of next or back; null at either end. */
export function moved(story: Story, at: At, by: 1 | -1, reducedMotion = false): At | null {
  // With reduced motion the route is shown finished (SHOW-3).
  const finished = (screen: Screen) => reducedMotion && screen.screen === 'route';
  const here = story.screens[at.screen];
  if (!finished(here) && (by === 1 ? at.step < stepsOf(story, here) : at.step > 0)) return { screen: at.screen, step: at.step + by };
  const to = at.screen + by;
  if (to < 0 || to >= story.screens.length) return null;
  // Going forward a screen starts at its title; going back, it is as it ended.
  return { screen: to, step: by === -1 || finished(story.screens[to]) ? stepsOf(story, story.screens[to]) : 0 };
}

export function screenTitle(screen: Screen): string {
  if (screen.screen === 'cover') return screen.name;
  if (screen.screen === 'stop') return screen.place;
  if (screen.screen === 'highlight') return screen.title;
  return { highlights: 'The highlights', route: 'The route', comparison: 'Side by side', numbers: 'In numbers', wrap_up: 'What do you think?' }[screen.screen];
}
