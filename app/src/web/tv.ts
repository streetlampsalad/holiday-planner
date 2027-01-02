// The TV page (specs/0009, SHOW-12 and SHOW-13). It has no controls: it shows what the remote says.
// It runs on Chromium 68, so it uses no framework and no newer methods.
// Fixed weights of Inter. The design system's variable font runs its letters together in Chromium 68.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/inter/latin-900.css';
import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/inter/latin-ext-800.css';
import '@fontsource/inter/latin-ext-900.css';
import '../../../design-system/tokens.css';
import '../../../design-system/components.css';
import '../../../design-system/icons.css';
import '../../../design-system/story.css';
import '../../../design-system/looks.css';
import './tv.css';
import { createPlayer } from './tv-video.ts';
import type { Outline } from '../present/map.ts';
import { createPresentation, type Presentation } from '../present/render.ts';
import type { ShowState } from '../server/show.ts';
import type { Story } from '../server/story.ts';

const root = document.getElementById('root')!;
root.className = 'tv';
let presentation: Presentation | null = null;
let shown = '';
let revision = -1;
let finished = 0;
let outline: Outline | null = null;
const player = createPlayer(root);

function get<T>(path: string): Promise<T> {
  return fetch(path).then((res) => {
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return res.json() as Promise<T>;
  });
}

function say(words: string) {
  if (presentation) presentation.destroy();
  presentation = null;
  shown = '';
  player.stop();
  root.textContent = '';
  const line = document.createElement('p');
  line.className = 'tv__message';
  line.textContent = words;
  root.appendChild(line);
}

// Nothing still stays on the screen for long: without a press it goes black (SHOW-20).
let resting: number | undefined;
function wake(after: number) {
  window.clearTimeout(resting);
  root.classList.remove('tv--resting');
  resting = window.setTimeout(() => root.classList.add('tv--resting'), after);
}

// A video becoming ready is not a press, so it does not keep a still picture lit.
let pressed = '';
let pictures = '';
function told(state: ShowState) {
  const now = `${JSON.stringify(state.show)} ${state.rev}`;
  const what = `${state.video} ${state.next} ${state.live} ${state.ready && state.ready.made}`;
  if (now !== pressed || what === pictures) wake(state.rest);
  pressed = now;
  pictures = what;
}

/** The last "Play the route again" that the page has acted on (SHOW-3). */
let replayed = 0;
/** Which kind each screen of the presentation that is up is. */
let kinds: string[] = [];

async function follow(state: ShowState) {
  const show = state.show;
  if (!show) return say('Press "Show on the TV" on your phone.');
  const query = show.others.map((id) => `with=${encodeURIComponent(id)}`).concat(show.costs ? [] : ['costs=off']).join('&');
  const path = `/api/versions/${encodeURIComponent(show.version)}/story?${query}`;
  let fresh = false;
  if (path !== shown || state.rev !== revision) {
    const story = await get<Story>(path);
    kinds = story.screens.map((s) => s.screen);
    if (!outline) outline = await get<Outline>('/data/outline.geojson');
    if (presentation && path === shown) {
      presentation.update(story);
    } else {
      if (presentation) presentation.destroy();
      player.stop();
      root.textContent = '';
      const trip = show.version.split('.')[0];
      fresh = true;
      presentation = createPresentation(root, story, {
        outline,
        reducedMotion: false,
        photoUrl: (place, activity, width) => `/api/photos/${encodeURIComponent(trip)}/${encodeURIComponent(place)}?w=${width}${activity ? `&activity=${encodeURIComponent(activity)}` : ''}`,
      });
    }
    shown = path;
    revision = state.rev;
  }
  const up = presentation!;
  const go = () => {
    const at = up.position();
    if (at.screen !== show.screen || (at.steps > 0 && at.step !== show.step)) up.goTo(show.screen, show.step);
  };
  const ending = (show.finish ?? 0) > finished;
  finished = show.finish ?? 0;
  if (fresh) {
    go();
    // Under a video nothing of the page is seen, so its clip is not played as well.
    if (state.video) up.finish();
  }
  const route = kinds[show.screen] === 'route';
  player.follow(state, show.screen, show.step, route, (still) => {
    // A video may end after the presentation it covered has gone.
    if (presentation !== up) return;
    // With no video, the page draws the route again itself, once for each press (SHOW-3).
    const again = (show.replay ?? 0) !== replayed && Boolean(show.replay);
    replayed = show.replay ?? 0;
    const there = up.position().screen === show.screen;
    go();
    if (still) up.finish();
    else if (again && there) up.replay();
  });
  if (ending) {
    // A press while the route plays goes to its end (SHOW-19).
    if (route) go();
    up.finish();
    player.finish();
  }
}

say('Waiting for your phone…');
const events = new EventSource('/api/show/events');
// One at a time, so that a slow answer cannot overtake a newer one.
let queue: Promise<unknown> = Promise.resolve();
events.onmessage = (event) => {
  const state = JSON.parse(event.data as string) as ShowState;
  told(state);
  queue = queue.then(() => follow(state)).catch((error: unknown) => {
    console.error(String(error));
    say('This could not be shown. Press "Show on the TV" again.');
  });
};
events.onerror = () => {
  if (events.readyState === EventSource.CLOSED) say('The connection ended. Open the TV address from Holiday Planner again.');
};
