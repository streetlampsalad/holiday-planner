// Where a presentation is and where next and back lead. The presentation and the phone remote share it.
import type { Screen, StopScreen, Story } from '../server/story.ts';

/** The longest any movement but the route's lasts. Next during one goes to its end (SHOW-19). */
export const MOVING_MS = 1200;
/** A screen fades in before anything is drawn on it. */
export const ENTERING_MS = 600;
/** A stop arriving: it fades in, and then its leg draws. */
export const ARRIVING_MS = ENTERING_MS + MOVING_MS;

export interface At {
  screen: number;
  /** Steps taken on this screen since it came up. */
  step: number;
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
  // The collage, where there are photos. Everything else comes by itself.
  return screen.screen === 'stop' && picturesOf(story, screen).length ? 1 : 0;
}

/** One press of next or back; null at either end. */
export function moved(story: Story, at: At, by: 1 | -1): At | null {
  const here = story.screens[at.screen];
  if (by === 1 ? at.step < stepsOf(story, here) : at.step > 0) return { screen: at.screen, step: at.step + by };
  const to = at.screen + by;
  if (to < 0 || to >= story.screens.length) return null;
  // Going forward a screen starts at its first step; going back, it is as it ended.
  return { screen: to, step: by === -1 ? stepsOf(story, story.screens[to]) : 0 };
}

export function screenTitle(screen: Screen): string {
  if (screen.screen === 'cover') return screen.name;
  if (screen.screen === 'stop') return screen.place;
  if (screen.screen === 'highlight') return screen.title;
  return { highlights: 'The highlights', route: 'The route', comparison: 'Side by side', numbers: 'In numbers', wrap_up: 'What do you think?' }[screen.screen];
}
