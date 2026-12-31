// Where a presentation is and where next and back lead. The presentation and the phone remote share it.
import type { Screen, Story } from '../server/story.ts';

export interface At {
  screen: number;
  /** Legs drawn so far, on the route screen. */
  step: number;
}

export function legsOf(story: Story): number {
  const route = story.screens.filter((s) => s.screen === 'route')[0];
  return story.map.features.length && route && route.screen === 'route' ? route.legs.length : 0;
}

/** One press of next or back. The route draws a leg at a time before moving on; null at either end. */
export function moved(story: Story, at: At, by: 1 | -1, reducedMotion = false): At | null {
  const legs = legsOf(story);
  const steps = story.screens[at.screen].screen === 'route' ? legs : 0;
  if (steps && !reducedMotion && (by === 1 ? at.step < steps : at.step > 0)) return { screen: at.screen, step: at.step + by };
  const to = at.screen + by;
  if (to < 0 || to >= story.screens.length) return null;
  // Going forward the route starts empty; coming back to it, it is complete.
  return { screen: to, step: reducedMotion || by === -1 ? legs : 0 };
}

export function screenTitle(screen: Screen): string {
  if (screen.screen === 'cover') return screen.name;
  if (screen.screen === 'stop') return screen.place;
  return { route: 'The route', comparison: 'Side by side', numbers: 'In numbers', wrap_up: 'What do you think?' }[screen.screen];
}
